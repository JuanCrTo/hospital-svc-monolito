import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AppointmentService } from 'src/appointment/appointment.service'
import { parseIsoDate } from 'src/common/utils/date.util'
import { ProviderAvailabilityService } from 'src/directory/services/provider-availability.service'
import { ProviderDirectoryService } from 'src/directory/services/provider-directory.service'
import { ProviderProfileResponseDto } from 'src/directory/dto/response/provider-profile-response.dto'
import { NotificationService } from 'src/notification/notification.service'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { PortalAppointmentService } from '../care/services/portal-appointment.service'
import { PortalAppointmentResponseDto } from '../care/dto/response/portal-appointment-response.dto'
import { BookingPolicy, bookingPolicy, DEFAULT_SEARCH_DAYS, MAX_PROVIDERS_PER_SEARCH, MAX_SEARCH_DAYS } from './portal-booking.constants'
import {
  BookingOptionsResponseDto,
  BookingSearchQueryDto,
  BookingSearchResponseDto,
  BookingSlotDto,
  SelfBookRequestDto
} from './dto/portal-booking.dto'
import { addDays, blockedDays, DAY_MS, isBlocked, isoDay, localDay, withinLead } from './portal-booking-calendar'

const UPCOMING_SQL = `
  SELECT count(*)::int AS "count" FROM "appointments"
  WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "status" = 'scheduled' AND "starts_at" >= now()
`

/**
 * Autoagendamiento de punta a punta: especialidad → profesional (o el primero disponible) → sede → cupo → confirmación.
 *
 * - Los cupos salen de `ProviderAvailabilityService` (las mismas agendas, cuadrícula, sedes activas, citas que ocupan al
 *   profesional en cualquier sede y consultorios que ve el personal) y además se quitan los que no cumplen la política del
 *   portal: anticipación mínima/máxima, festivos del hospital y ausencias del profesional.
 * - La reserva vuelve a validar esa política y delega en `AppointmentService.createAppointment` (bloqueo por profesional y
 *   paciente, cupo exacto de la agenda, solapes, restricción de exclusión en BD, tope de citas futuras bajo el bloqueo y
 *   auditoría en la misma transacción): dos pacientes nunca obtienen el mismo cupo.
 */
@Injectable()
export class PortalBookingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly appointmentService: AppointmentService,
    private readonly availabilityService: ProviderAvailabilityService,
    private readonly providerDirectoryService: ProviderDirectoryService,
    private readonly portalAppointmentService: PortalAppointmentService,
    private readonly notificationService: NotificationService
  ) {}

  async options(patient: PatientContext, specialtyId: string): Promise<BookingOptionsResponseDto> {
    const policy = bookingPolicy()
    const providers = await this.bookableProviders(patient.tenantId, specialtyId)
    return {
      policy: { ...policy, upcoming: await this.upcomingCount(patient) },
      providers: providers.map(p => ({
        providerId: p.providerId,
        profileId: p.id,
        displayName: p.displayName,
        professionalTitle: p.professionalTitle,
        facilities: p.facilities
      }))
    }
  }

  async search(patient: PatientContext, query: BookingSearchQueryDto): Promise<BookingSearchResponseDto> {
    const policy = bookingPolicy()
    let providers = await this.bookableProviders(patient.tenantId, query.specialtyId, query.facilityId)
    if (query.providerId) {
      providers = providers.filter(p => p.providerId === query.providerId)
      if (providers.length === 0) throw new NotFoundException('No hay profesionales disponibles para esa especialidad y sede')
    }
    providers = providers.slice(0, MAX_PROVIDERS_PER_SEARCH)

    const today = isoDay(new Date(Date.now() - DAY_MS)) // un día atrás: cubre sedes al oeste de UTC; la anticipación filtra lo pasado
    const from = query.from ?? today
    const to = query.to ?? addDays(from, DEFAULT_SEARCH_DAYS)
    const span = (Date.parse(to) - Date.parse(from)) / DAY_MS
    if (span < 0) throw new BadRequestException('La fecha inicial debe ser anterior a la final')
    if (span > MAX_SEARCH_DAYS) throw new BadRequestException(`La búsqueda no puede abarcar más de ${MAX_SEARCH_DAYS} días`)
    if (providers.length === 0) return { from, to, slots: [] }

    const window = this.availabilityService.resolveWindow(from, to)
    const results = await Promise.all(
      providers.map(async provider => {
        const availability = await this.availabilityService.findAvailableSlots({
          tenantId: patient.tenantId,
          providerUserId: provider.providerId,
          facilityId: query.facilityId ?? null,
          ...window
        })
        return availability.slots.map((slot): BookingSlotDto => ({ ...slot, providerId: provider.providerId, providerName: provider.displayName }))
      })
    )
    const candidates = results.flat()
    const blocked = await this.blockedDays(patient.tenantId, [...new Set(candidates.map(s => s.providerId))], from, addDays(to, 1))
    const slots = candidates
      .filter(
        slot => this.withinLead(new Date(slot.startsAt), policy) && !this.isBlocked(blocked, slot.providerId, new Date(slot.startsAt), slot.timezone)
      )
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || a.providerName.localeCompare(b.providerName))
    return { from, to, slots }
  }

  async book(patient: PatientContext, dto: SelfBookRequestDto): Promise<PortalAppointmentResponseDto> {
    const policy = bookingPolicy()
    const startsAt = parseIsoDate(dto.startsAt, 'startsAt')
    if (startsAt.getTime() <= Date.now()) throw new BadRequestException('La cita debe ser en una fecha futura')
    if (!this.withinLead(startsAt, policy)) {
      throw new BadRequestException(
        `Las citas en línea se agendan con al menos ${policy.minLeadMinutes} minutos y como máximo ${policy.maxLeadDays} días de anticipación`
      )
    }

    const provider = (await this.bookableProviders(patient.tenantId, dto.specialtyId, dto.facilityId)).find(p => p.providerId === dto.providerId)
    if (!provider) throw new BadRequestException('El profesional no ofrece esa especialidad en línea en esa sede')

    const [{ timezone }]: Array<{ timezone: string }> = await this.dataSource.query(
      `SELECT "timezone" FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2`,
      [dto.facilityId, patient.tenantId]
    )
    const day = localDay(startsAt, timezone)
    const blocked = await this.blockedDays(patient.tenantId, [dto.providerId], day, day)
    if (this.isBlocked(blocked, dto.providerId, startsAt, timezone)) {
      throw new ConflictException('El profesional no atiende ese día (festivo o ausencia). Elige otra fecha.')
    }

    const created = await this.appointmentService.createAppointment(
      { patientId: patient.patientId, providerId: dto.providerId, startsAt: dto.startsAt, reason: dto.reason?.trim() || undefined },
      patient.tenantId,
      dto.facilityId,
      patient.userId,
      { exactSlot: true, maxUpcomingForPatient: policy.maxUpcoming }
    )

    const appointment = await this.portalAppointmentService.findOne(patient, created.id)
    const when = startsAt.toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short', timeZone: appointment.facilityTimezone ?? timezone })
    await this.notificationService.notifyPatientSafely({
      tenantId: patient.tenantId,
      patientId: patient.patientId,
      type: 'appointment',
      title: 'Cita agendada',
      body: `Tu cita con ${appointment.providerName ?? 'el profesional'} quedó agendada. Fecha: ${when}${appointment.facilityName ? `, ${appointment.facilityName}` : ''}.`,
      link: `/portal/appointments/${appointment.id}`,
      resourceType: 'appointment',
      resourceId: appointment.id
    })
    return appointment
  }

  private async bookableProviders(tenantId: string, specialtyId: string, facilityId?: string): Promise<ProviderProfileResponseDto[]> {
    const providers = await this.providerDirectoryService.list(tenantId, { specialtyId, facilityId, onlyBookable: true })
    return providers.filter(p => p.facilities.length > 0)
  }

  private async upcomingCount(patient: PatientContext): Promise<number> {
    const [{ count }]: Array<{ count: number }> = await this.dataSource.query(UPCOMING_SQL, [patient.tenantId, patient.patientId])
    return Number(count)
  }

  private withinLead(startsAt: Date, policy: BookingPolicy): boolean {
    return withinLead(startsAt, policy)
  }

  private blockedDays(tenantId: string, providerIds: string[], from: string, to: string): Promise<Set<string>> {
    return blockedDays((sql, params) => this.dataSource.query(sql, params), tenantId, providerIds, from, to)
  }

  private isBlocked(blocked: Set<string>, providerId: string, startsAt: Date, timezone: string): boolean {
    return isBlocked(blocked, providerId, startsAt, timezone)
  }
}
