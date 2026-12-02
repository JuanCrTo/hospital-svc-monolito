import { assertPortalCalendar } from '../../booking/portal-booking-calendar'
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import { AppointmentService } from 'src/appointment/appointment.service'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { CancelAppointmentRequestDto } from 'src/appointment/dto/request/cancel-appointment-request.dto'
import { RescheduleAppointmentRequestDto } from 'src/appointment/dto/request/reschedule-appointment-request.dto'
import { parseIsoDate } from 'src/common/utils/date.util'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { ProviderDirectoryService } from 'src/directory/services/provider-directory.service'
import { Facility } from 'src/facility/model/facility.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import { MAX_ACTIVE_PORTAL_APPOINTMENTS, MIN_HOURS_BEFORE_CHANGE } from '../constants/care.constants'
import { PortalAppointmentFilters } from '../interfaces/care.interface'
import { BookAppointmentRequestDto } from '../dto/request/book-appointment-request.dto'
import { PortalAppointmentResponseDto } from '../dto/response/portal-appointment-response.dto'
import { mapPortalAppointment } from '../mapper/care-response.mapper'

/**
 * Autoservicio de citas: delega las reglas de agenda (cobertura de horario, solapamiento,
 * bloqueo por profesional) en AppointmentService y añade las reglas propias del portal.
 */
@Injectable()
export class PortalAppointmentService {
  constructor(
    @InjectRepository(Appointment)
    private readonly appointmentRepository: Repository<Appointment>,
    @InjectRepository(ProviderProfile)
    private readonly profileRepository: Repository<ProviderProfile>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    private readonly appointmentService: AppointmentService,
    private readonly providerDirectoryService: ProviderDirectoryService,
    private readonly notificationService: NotificationService
  ) {}

  /** Las mismas reglas de calendario que el asistente de autoagendamiento (anticipación, festivos, ausencias). */
  private readonly query = (sql: string, params: unknown[]) => this.appointmentRepository.manager.query(sql, params)

  async list(patient: PatientContext, filters: PortalAppointmentFilters = {}): Promise<PortalAppointmentResponseDto[]> {
    const query = this.appointmentRepository
      .createQueryBuilder('appointment')
      .where('appointment.tenant_id = :tenantId', { tenantId: patient.tenantId })
      .andWhere('appointment.patient_id = :patientId', { patientId: patient.patientId })

    if (filters.status) query.andWhere('appointment.status = :status', { status: filters.status })
    if (filters.scope === 'upcoming') query.andWhere('appointment.starts_at >= now()')
    if (filters.scope === 'past') query.andWhere('appointment.starts_at < now()')

    const order = filters.scope === 'upcoming' ? 'ASC' : 'DESC'
    const appointments = await query.orderBy('appointment.starts_at', order).getMany()
    return this.enrich(patient.tenantId, appointments)
  }

  async findOne(patient: PatientContext, id: string): Promise<PortalAppointmentResponseDto> {
    const [enriched] = await this.enrich(patient.tenantId, [await this.getOwned(patient, id)])
    return enriched
  }

  async book(patient: PatientContext, dto: BookAppointmentRequestDto): Promise<PortalAppointmentResponseDto> {
    const startsAt = parseIsoDate(dto.startsAt, 'startsAt')
    if (startsAt.getTime() <= Date.now()) throw new BadRequestException('La cita debe ser en una fecha futura')

    await this.providerDirectoryService.assertBookableProvider(dto.providerId, patient.tenantId)
    await assertPortalCalendar(this.query, { tenantId: patient.tenantId, providerId: dto.providerId, facilityId: dto.facilityId, startsAt })
    const created = await this.appointmentService.createAppointment(
      {
        patientId: patient.patientId,
        providerId: dto.providerId,
        startsAt: dto.startsAt,
        durationMinutes: dto.durationMinutes,
        reason: dto.reason
      },
      patient.tenantId,
      dto.facilityId,
      patient.userId,
      { exactSlot: true, maxUpcomingForPatient: MAX_ACTIVE_PORTAL_APPOINTMENTS }
    )

    const appointment = await this.findOne(patient, created.id)
    await this.notify(patient, appointment, 'Cita agendada', `Tu cita con ${appointment.providerName ?? 'el profesional'} quedó agendada.`)
    return appointment
  }

  async cancel(patient: PatientContext, id: string, dto: CancelAppointmentRequestDto): Promise<PortalAppointmentResponseDto> {
    const appointment = await this.getOwned(patient, id)
    this.assertChangeable(appointment)
    await this.appointmentService.cancel(id, dto, patient.tenantId, appointment.facilityId, patient.userId)

    const updated = await this.findOne(patient, id)
    await this.notify(patient, updated, 'Cita cancelada', 'Tu cita fue cancelada. Puedes agendar una nueva desde el directorio médico.')
    return updated
  }

  async reschedule(patient: PatientContext, id: string, dto: RescheduleAppointmentRequestDto): Promise<PortalAppointmentResponseDto> {
    const appointment = await this.getOwned(patient, id)
    this.assertChangeable(appointment)
    const startsAt = parseIsoDate(dto.startsAt, 'startsAt')
    if (startsAt.getTime() <= Date.now()) throw new BadRequestException('El nuevo horario debe ser en una fecha futura')
    await assertPortalCalendar(this.query, {
      tenantId: patient.tenantId,
      providerId: appointment.providerUserId,
      facilityId: appointment.facilityId,
      startsAt
    })

    await this.appointmentService.reschedule(id, dto, patient.tenantId, appointment.facilityId, patient.userId, { exactSlot: true })
    const updated = await this.findOne(patient, id)
    await this.notify(patient, updated, 'Cita reprogramada', 'Tu cita fue reprogramada correctamente.')
    return updated
  }

  private async getOwned(patient: PatientContext, id: string): Promise<Appointment> {
    const appointment = await this.appointmentRepository.findOne({ where: { id, tenantId: patient.tenantId, patientId: patient.patientId } })
    if (!appointment) throw new NotFoundException('Appointment not found')
    return appointment
  }

  private isChangeable(appointment: Appointment): boolean {
    const limit = Date.now() + MIN_HOURS_BEFORE_CHANGE * 3_600_000
    return appointment.status === 'scheduled' && appointment.startsAt.getTime() > limit
  }

  private assertChangeable(appointment: Appointment): void {
    if (appointment.status !== 'scheduled') throw new ConflictException('Only scheduled appointments can be changed')
    if (!this.isChangeable(appointment)) {
      throw new ConflictException(`Appointments can only be changed up to ${MIN_HOURS_BEFORE_CHANGE} hours before; please call the hospital`)
    }
  }

  private async enrich(tenantId: string, appointments: Appointment[]): Promise<PortalAppointmentResponseDto[]> {
    if (appointments.length === 0) return []
    const providerIds = [...new Set(appointments.map(a => a.providerUserId))]
    const facilityIds = [...new Set(appointments.map(a => a.facilityId))]

    const [profiles, facilities] = await Promise.all([
      this.profileRepository.find({ where: { tenantId, userId: In(providerIds) }, select: { id: true, userId: true, displayName: true } }),
      this.facilityRepository.find({ where: { tenantId, id: In(facilityIds) }, select: { id: true, name: true, timezone: true } })
    ])
    const providerNames = new Map(profiles.map(p => [p.userId, p.displayName]))
    const providerProfiles = new Map(profiles.map(p => [p.userId, p.id]))
    const facilityNames = new Map(facilities.map(f => [f.id, f.name]))
    const facilityZones = new Map(facilities.map(f => [f.id, f.timezone]))

    return appointments.map(appointment =>
      mapPortalAppointment(appointment, {
        providerName: providerNames.get(appointment.providerUserId) ?? null,
        providerProfileId: providerProfiles.get(appointment.providerUserId) ?? null,
        facilityName: facilityNames.get(appointment.facilityId) ?? null,
        facilityTimezone: facilityZones.get(appointment.facilityId) ?? null,
        changeable: this.isChangeable(appointment)
      })
    )
  }

  private async notify(patient: PatientContext, appointment: PortalAppointmentResponseDto, title: string, body: string): Promise<void> {
    const when = new Date(appointment.startsAt).toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Bogota' })
    await this.notificationService.notifyPatientSafely({
      tenantId: patient.tenantId,
      patientId: patient.patientId,
      type: 'appointment',
      title,
      body: `${body} Fecha: ${when}${appointment.facilityName ? `, ${appointment.facilityName}` : ''}.`,
      link: `/portal/appointments/${appointment.id}`,
      resourceType: 'appointment',
      resourceId: appointment.id
    })
  }
}
