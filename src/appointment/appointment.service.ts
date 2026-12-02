import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Appointment, AppointmentStatus } from './model/appointment.entity'
import { ProviderSchedule } from './model/provider-schedule.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { FacilityAssignment } from 'src/iam/model/facility-assignment.entity'
import { PatientService } from 'src/patient/patient.service'
import { CreateProviderScheduleRequestDto } from './dto/request/create-provider-schedule-request.dto'
import { UpdateProviderScheduleRequestDto } from './dto/request/update-provider-schedule-request.dto'
import { CreateAppointmentRequestDto } from './dto/request/create-appointment-request.dto'
import { RescheduleAppointmentRequestDto } from './dto/request/reschedule-appointment-request.dto'
import { CancelAppointmentRequestDto } from './dto/request/cancel-appointment-request.dto'
import { AppointmentResponseDto } from './dto/response/appointment-response.dto'
import { ProviderScheduleResponseDto } from './dto/response/provider-schedule-response.dto'
import { mapAppointmentToDto, mapProviderScheduleToDto } from './mapper/appointment-response.mapper'

export interface AppointmentFilters {
  patientId?: string
  providerId?: string
  status?: AppointmentStatus
  from?: string
  to?: string
}

export interface SlotOptions {
  /** Portal: la cita debe ocupar exactamente UN cupo de la agenda (sin duraciones libres). */
  exactSlot?: boolean
  /** Portal: máximo de citas futuras agendadas por paciente; se cuenta bajo el bloqueo del paciente (sin carreras). */
  maxUpcomingForPatient?: number
}

const BLOCKING_STATUSES: AppointmentStatus[] = ['scheduled', 'checked_in']

interface CandidateSchedule {
  id: string
  start_time: string
  end_time: string
  slot_minutes: number
  room_id: string | null
  local_minute: number
  local_second: number
}

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/**
 * Citas bajo concurrencia. Reglas (la BD respalda las críticas con restricciones de exclusión y un trigger de estados):
 * - bloqueo por profesional y por paciente a nivel de HOSPITAL (no de sede), tomados siempre en el mismo orden;
 * - la cita cae en la cuadrícula de una agenda activa, dura uno o varios cupos completos y no cruza medianoche;
 * - nunca en el pasado;
 * - consultorio (opcional): se hereda de la agenda o se indica; debe estar activo y se bloquea por consultorio (la BD respalda con
 *   una restricción de exclusión por consultorio y un trigger que impide asignar a un consultorio no activo);
 * - cada cambio de estado es una escritura condicionada al estado leído (`UPDATE … WHERE status IN …`) y queda auditado
 *   en la misma transacción.
 */
@Injectable()
export class AppointmentService {
  constructor(
    @InjectRepository(Appointment)
    private readonly appointmentRepository: Repository<Appointment>,
    @InjectRepository(ProviderSchedule)
    private readonly scheduleRepository: Repository<ProviderSchedule>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    @InjectRepository(FacilityAssignment)
    private readonly facilityAssignmentRepository: Repository<FacilityAssignment>,
    private readonly patientService: PatientService,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async createAppointment(
    dto: CreateAppointmentRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string,
    options: SlotOptions = {}
  ): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    const startsAt = this.parseFutureDate(dto.startsAt, 'startsAt')

    await this.patientService.findById(dto.patientId, tenantId)
    await this.assertProviderAssigned(dto.providerId, tenantId, facilityId)

    return this.dataSource.transaction(async manager => {
      await this.lockParties(manager, tenantId, dto.providerId, dto.patientId, dto.roomId)
      if (options.maxUpcomingForPatient !== undefined) {
        const upcoming = await manager
          .getRepository(Appointment)
          .createQueryBuilder('appointment')
          .where('appointment.tenant_id = :tenantId', { tenantId })
          .andWhere('appointment.patient_id = :patientId', { patientId: dto.patientId })
          .andWhere("appointment.status = 'scheduled'")
          .andWhere('appointment.starts_at >= now()')
          .getCount()
        if (upcoming >= options.maxUpcomingForPatient) {
          throw new ConflictException(`Puedes tener como máximo ${options.maxUpcomingForPatient} citas próximas agendadas desde el portal`)
        }
      }
      const { schedule, durationMinutes } = await this.resolveSlot(
        manager,
        dto.providerId,
        tenantId,
        facilityId,
        startsAt,
        dto.durationMinutes,
        options,
        dto.scheduleId
      )
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000)
      const roomId = dto.roomId ?? schedule.room_id ?? null
      if (roomId) {
        if (!dto.roomId) await this.lockRoom(manager, tenantId, roomId)
        await this.assertRoomUsable(manager, tenantId, facilityId, roomId)
      }
      await this.assertNoOverlap(manager, tenantId, dto.providerId, dto.patientId, startsAt, endsAt, roomId)

      const repository = manager.getRepository(Appointment)
      const saved = await repository.save(
        repository.create({
          tenantId,
          facilityId,
          patientId: dto.patientId,
          providerUserId: dto.providerId,
          scheduleId: schedule.id,
          roomId,
          startsAt,
          endsAt,
          status: 'scheduled',
          reason: dto.reason ?? null,
          createdBy: actorUserId
        })
      )
      await this.audit(manager, saved, actorUserId, 'CREATE', null, { status: 'scheduled', startsAt, endsAt, providerUserId: saved.providerUserId, roomId })
      return mapAppointmentToDto(saved)
    })
  }

  async findAll(tenantId: string, facilityId: string, filters: AppointmentFilters = {}): Promise<AppointmentResponseDto[]> {
    this.assertFacility(facilityId)
    const query = this.appointmentRepository
      .createQueryBuilder('appointment')
      .where('appointment.tenant_id = :tenantId', { tenantId })
      .andWhere('appointment.facility_id = :facilityId', { facilityId })

    if (filters.patientId) query.andWhere('appointment.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.providerId) query.andWhere('appointment.provider_user_id = :providerId', { providerId: filters.providerId })
    if (filters.status) query.andWhere('appointment.status = :status', { status: filters.status })
    if (filters.from) query.andWhere('appointment.starts_at >= :from', { from: this.parseDate(filters.from, 'from') })
    if (filters.to) query.andWhere('appointment.starts_at <= :to', { to: this.parseDate(filters.to, 'to') })

    const appointments = await query.orderBy('appointment.starts_at', 'ASC').getMany()
    return appointments.map(mapAppointmentToDto)
  }

  async findById(id: string, tenantId: string, facilityId: string): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    const appointment = await this.appointmentRepository.findOne({ where: { id, tenantId, facilityId } })
    if (!appointment) throw new NotFoundException('Appointment not found')
    return mapAppointmentToDto(appointment)
  }

  async reschedule(
    id: string,
    dto: RescheduleAppointmentRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string,
    options: SlotOptions = {}
  ): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    const startsAt = this.parseFutureDate(dto.startsAt, 'startsAt')
    const current = await this.getOrFail(id, tenantId, facilityId)

    return this.dataSource.transaction(async manager => {
      await this.lockParties(manager, tenantId, current.providerUserId, current.patientId, dto.roomId)
      const appointment = await this.getOrFail(id, tenantId, facilityId, manager)
      if (appointment.status !== 'scheduled') throw new ConflictException('Only scheduled appointments can be rescheduled')

      const originalMinutes = Math.round((appointment.endsAt.getTime() - appointment.startsAt.getTime()) / 60_000)
      const { schedule, durationMinutes } = await this.resolveSlot(
        manager,
        appointment.providerUserId,
        tenantId,
        facilityId,
        startsAt,
        dto.durationMinutes ?? (options.exactSlot ? undefined : originalMinutes),
        options
      )
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000)
      // Consultorio: el indicado, si no el de la nueva agenda, si no el que ya tenía la cita.
      const roomId = dto.roomId ?? schedule.room_id ?? appointment.roomId
      if (roomId) {
        if (!dto.roomId) await this.lockRoom(manager, tenantId, roomId)
        await this.assertRoomUsable(manager, tenantId, facilityId, roomId)
      }
      await this.assertNoOverlap(manager, tenantId, appointment.providerUserId, appointment.patientId, startsAt, endsAt, roomId, id)

      await this.transition(manager, appointment, ['scheduled'], { startsAt, endsAt, scheduleId: schedule.id, roomId })
      await this.audit(
        manager,
        appointment,
        actorUserId,
        'UPDATE',
        { startsAt: appointment.startsAt, endsAt: appointment.endsAt, roomId: appointment.roomId },
        { startsAt, endsAt, scheduleId: schedule.id, roomId }
      )
      return mapAppointmentToDto(await this.getOrFail(id, tenantId, facilityId, manager))
    })
  }

  /** Solo una cita agendada se cancela (si el paciente ya llegó, se cierra como completada o inasistencia). */
  async cancel(id: string, dto: CancelAppointmentRequestDto, tenantId: string, facilityId: string, actorUserId: string): Promise<AppointmentResponseDto> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('A cancellation reason is required')
    return this.changeStatus(id, tenantId, facilityId, actorUserId, ['scheduled'], 'cancelled', {
      cancellationReason: reason,
      canceledAt: new Date()
    })
  }

  /** Llegada del paciente: solo el mismo día local de la sede de la cita. */
  async checkIn(id: string, tenantId: string, facilityId: string, actorUserId: string): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    const [row]: Array<{ same_day: boolean }> = await this.dataSource.query(
      `SELECT (a."starts_at" AT TIME ZONE f."timezone")::date = (now() AT TIME ZONE f."timezone")::date AS "same_day"
       FROM "appointments" a JOIN "facilities" f ON f."id" = a."facility_id"
       WHERE a."id" = $1 AND a."tenant_id" = $2 AND a."facility_id" = $3`,
      [id, tenantId, facilityId]
    )
    if (!row) throw new NotFoundException('Appointment not found')
    if (!row.same_day) throw new ConflictException('Check-in is only allowed on the day of the appointment')
    return this.changeStatus(id, tenantId, facilityId, actorUserId, ['scheduled'], 'checked_in')
  }

  /** Cierre de una cita atendida. */
  async complete(id: string, tenantId: string, facilityId: string, actorUserId: string): Promise<AppointmentResponseDto> {
    return this.changeStatus(id, tenantId, facilityId, actorUserId, ['checked_in'], 'completed')
  }

  /** Inasistencia: solo una cita agendada cuya hora ya pasó (libera el cupo). */
  async markNoShow(id: string, tenantId: string, facilityId: string, actorUserId: string): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    const appointment = await this.getOrFail(id, tenantId, facilityId)
    if (appointment.startsAt.getTime() > Date.now()) throw new ConflictException('A no-show can only be recorded after the appointment time')
    return this.changeStatus(id, tenantId, facilityId, actorUserId, ['scheduled'], 'no_show')
  }

  async createSchedule(dto: CreateProviderScheduleRequestDto, tenantId: string, facilityId: string): Promise<ProviderScheduleResponseDto> {
    this.assertFacility(facilityId)
    if (dto.startTime >= dto.endTime) throw new BadRequestException('startTime must be before endTime')
    const slotMinutes = dto.slotMinutes ?? 30
    if ((toMinutes(dto.endTime) - toMinutes(dto.startTime)) % slotMinutes !== 0) {
      throw new BadRequestException('The schedule length must be a whole number of slots')
    }
    await this.assertProviderAssigned(dto.providerId, tenantId, facilityId)

    const schedule = this.scheduleRepository.create({
      roomId: dto.roomId ?? null,
      tenantId,
      facilityId,
      providerUserId: dto.providerId,
      weekday: dto.weekday,
      startTime: dto.startTime,
      endTime: dto.endTime,
      slotMinutes,
      status: dto.status ?? 'active'
    })

    try {
      return await this.dataSource.transaction(async manager => {
        if (dto.roomId && schedule.status === 'active') await this.assertRoomUsable(manager, tenantId, facilityId, dto.roomId)
        const saved = await manager.getRepository(ProviderSchedule).save(schedule)
        if (saved.roomId) await this.auditSchedule(manager, saved, 'CREATE', null)
        return mapProviderScheduleToDto(saved)
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) throw new ConflictException('Provider schedule already exists')
      throw error
    }
  }

  async findSchedules(tenantId: string, facilityId: string, providerId?: string): Promise<ProviderScheduleResponseDto[]> {
    this.assertFacility(facilityId)
    const where = providerId ? { tenantId, facilityId, providerUserId: providerId } : { tenantId, facilityId }
    const schedules = await this.scheduleRepository.find({ where, order: { weekday: 'ASC', startTime: 'ASC' } })
    return schedules.map(mapProviderScheduleToDto)
  }

  /** Desactivar una agenda con citas futuras activas dejaría citas huérfanas: se exige reprogramarlas o cancelarlas antes. */
  async updateSchedule(id: string, dto: UpdateProviderScheduleRequestDto, tenantId: string, facilityId: string): Promise<ProviderScheduleResponseDto> {
    this.assertFacility(facilityId)
    return this.dataSource.transaction(async manager => {
      const schedules = manager.getRepository(ProviderSchedule)
      const schedule = await schedules.findOne({ where: { id, tenantId, facilityId } })
      if (!schedule) throw new NotFoundException('Provider schedule not found')
      await this.lockParties(manager, tenantId, schedule.providerUserId)
      if (dto.status === 'inactive' && schedule.status === 'active') await this.assertNoFutureAppointments(manager, schedule.id)
      const previousRoomId = schedule.roomId
      if (dto.status !== undefined) schedule.status = dto.status
      if (dto.roomId !== undefined) schedule.roomId = dto.roomId
      if (schedule.roomId && schedule.status === 'active' && schedule.roomId !== previousRoomId) {
        await this.assertRoomUsable(manager, tenantId, facilityId, schedule.roomId)
      }
      // Cambiar de consultorio con citas futuras en el actual lo rechaza el trigger de la agenda (409).
      const saved = await schedules.save(schedule)
      if (saved.roomId !== previousRoomId) await this.auditSchedule(manager, saved, 'UPDATE', previousRoomId)
      return mapProviderScheduleToDto(saved)
    })
  }

  /** Profesional dueño de una agenda (para la regla de "solo propio"). */
  async findScheduleProvider(id: string, tenantId: string, facilityId: string): Promise<string> {
    this.assertFacility(facilityId)
    const schedule = await this.scheduleRepository.findOne({ where: { id, tenantId, facilityId }, select: { id: true, providerUserId: true } })
    if (!schedule) throw new NotFoundException('Provider schedule not found')
    return schedule.providerUserId
  }

  async deleteSchedule(id: string, tenantId: string, facilityId: string): Promise<void> {
    this.assertFacility(facilityId)
    await this.dataSource.transaction(async manager => {
      const schedule = await manager.getRepository(ProviderSchedule).findOne({ where: { id, tenantId, facilityId } })
      if (!schedule) throw new NotFoundException('Provider schedule not found')
      await this.lockParties(manager, tenantId, schedule.providerUserId)
      await this.assertNoFutureAppointments(manager, schedule.id)
      await manager.getRepository(ProviderSchedule).delete({ id, tenantId, facilityId })
    })
  }

  // ── Internos ─────────────────────────────────────────────────────

  private async changeStatus(
    id: string,
    tenantId: string,
    facilityId: string,
    actorUserId: string,
    from: AppointmentStatus[],
    to: AppointmentStatus,
    extra: Partial<Appointment> = {}
  ): Promise<AppointmentResponseDto> {
    this.assertFacility(facilityId)
    return this.dataSource.transaction(async manager => {
      const appointment = await this.getOrFail(id, tenantId, facilityId, manager)
      await this.transition(manager, appointment, from, { status: to, ...extra })
      await this.audit(manager, appointment, actorUserId, 'STATE_CHANGE', { status: appointment.status }, { status: to, ...(extra.cancellationReason ? { reason: extra.cancellationReason } : {}) })
      return mapAppointmentToDto(await this.getOrFail(id, tenantId, facilityId, manager))
    })
  }

  /** Escritura condicionada: si otra petición cambió el estado entre la lectura y la escritura, no se pisa: 409. */
  private async transition(manager: EntityManager, appointment: Appointment, from: AppointmentStatus[], changes: Partial<Appointment>): Promise<void> {
    if (!from.includes(appointment.status)) {
      throw new ConflictException(`Appointment is ${appointment.status}; expected ${from.join(' or ')}`)
    }
    const result = await manager
      .createQueryBuilder()
      .update(Appointment)
      .set(changes)
      .where('id = :id AND tenant_id = :tenantId AND status IN (:...from)', { id: appointment.id, tenantId: appointment.tenantId, from })
      .execute()
    if (result.affected !== 1) throw new ConflictException('Appointment was modified concurrently; reload and try again')
  }

  /**
   * Agenda activa del profesional en la sede que cubre la hora pedida (en la zona horaria de la sede):
   * inicio alineado a la cuadrícula de cupos, duración = cupos completos (uno exacto en el portal), sin pasar del fin.
   * La aritmética se hace en minutos del día, así que una cita nunca "da la vuelta" a medianoche.
   */
  private async resolveSlot(
    manager: EntityManager,
    providerId: string,
    tenantId: string,
    facilityId: string,
    startsAt: Date,
    requestedMinutes: number | undefined,
    options: SlotOptions,
    scheduleId?: string
  ): Promise<{ schedule: CandidateSchedule; durationMinutes: number }> {
    const candidates: CandidateSchedule[] = await manager.query(
      `WITH local AS (
         SELECT ($4::timestamptz AT TIME ZONE f."timezone") AS ts FROM "facilities" f WHERE f."id" = $2
       )
       SELECT s."id", to_char(s."start_time", 'HH24:MI') AS "start_time", to_char(s."end_time", 'HH24:MI') AS "end_time",
              s."slot_minutes", s."room_id",
              (EXTRACT(HOUR FROM local.ts) * 60 + EXTRACT(MINUTE FROM local.ts))::int AS "local_minute",
              EXTRACT(SECOND FROM local.ts)::numeric AS "local_second"
       FROM "provider_schedules" s, local
       WHERE s."tenant_id" = $1 AND s."facility_id" = $2 AND s."provider_user_id" = $3 AND s."status" = 'active'
         AND s."weekday" = EXTRACT(DOW FROM local.ts)
         AND local.ts::time >= s."start_time" AND local.ts::time < s."end_time"
         AND ($5::uuid IS NULL OR s."id" = $5::uuid)`,
      [tenantId, facilityId, providerId, startsAt.toISOString(), scheduleId ?? null]
    )
    const schedule = candidates[0]
    if (!schedule) throw new ConflictException('El profesional no atiende en ese horario. Elige otro.')

    const slot = Number(schedule.slot_minutes)
    const offset = schedule.local_minute - toMinutes(schedule.start_time)
    if (Number(schedule.local_second) !== 0 || offset % slot !== 0) {
      throw new BadRequestException(`La cita debe empezar en un cupo de ${slot} minutos del horario (desde las ${schedule.start_time})`)
    }
    const durationMinutes = requestedMinutes ?? slot
    if (options.exactSlot && durationMinutes !== slot) throw new BadRequestException(`Las citas en línea duran exactamente un cupo de ${slot} minutos`)
    if (durationMinutes % slot !== 0) throw new BadRequestException(`La duración debe ser múltiplo del cupo de ${slot} minutos`)
    if (schedule.local_minute + durationMinutes > toMinutes(schedule.end_time)) {
      throw new ConflictException(`La cita terminaría después del fin del horario (${schedule.end_time})`)
    }
    return { schedule, durationMinutes }
  }

  /** Mensajes claros antes de llegar a la restricción de BD (que es la garantía final). */
  private async assertNoOverlap(
    manager: EntityManager,
    tenantId: string,
    providerId: string,
    patientId: string,
    startsAt: Date,
    endsAt: Date,
    roomId: string | null,
    excludeId?: string
  ): Promise<void> {
    const overlapping = (column: 'provider_user_id' | 'patient_id' | 'room_id', value: string) => {
      const query = manager
        .getRepository(Appointment)
        .createQueryBuilder('appointment')
        .where('appointment.tenant_id = :tenantId', { tenantId })
        .andWhere(`appointment.${column} = :value`, { value })
        .andWhere('appointment.status IN (:...statuses)', { statuses: BLOCKING_STATUSES })
        .andWhere('appointment.starts_at < :endsAt', { endsAt })
        .andWhere('appointment.ends_at > :startsAt', { startsAt })
      if (excludeId) query.andWhere('appointment.id != :excludeId', { excludeId })
      return query.getExists()
    }
    if (await overlapping('provider_user_id', providerId)) throw new ConflictException('Ese horario ya no está disponible: el profesional ya tiene una cita a esa hora. Elige otro.')
    if (await overlapping('patient_id', patientId)) throw new ConflictException('El paciente ya tiene una cita que se cruza con ese horario. Elige otro.')
    if (roomId && (await overlapping('room_id', roomId))) throw new ConflictException('El consultorio ya está reservado en ese horario. Elige otro.')
  }

  /** El consultorio debe ser de la sede y estar activo; FOR SHARE lo mantiene así hasta el final de la transacción. */
  private async assertRoomUsable(manager: EntityManager, tenantId: string, facilityId: string, roomId: string): Promise<void> {
    const [room]: Array<{ status: string }> = await manager.query(
      'SELECT "status" FROM "rooms" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 FOR SHARE',
      [roomId, tenantId, facilityId]
    )
    if (!room) throw new BadRequestException('Room not found in this facility')
    if (room.status !== 'active') throw new ConflictException(`The room is ${room.status} and cannot receive new appointments`)
  }

  private async lockRoom(manager: EntityManager, tenantId: string, roomId: string): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`appointment:room:${tenantId}:${roomId}`])
  }

  private async auditSchedule(manager: EntityManager, schedule: ProviderSchedule, action: 'CREATE' | 'UPDATE', previousRoomId: string | null): Promise<void> {
    await this.auditService.record(
      {
        action,
        resourceType: 'provider_schedule',
        resourceId: schedule.id,
        tenantId: schedule.tenantId,
        facilityId: schedule.facilityId,
        beforeSummary: action === 'UPDATE' ? { roomId: previousRoomId } : null,
        afterSummary: { roomId: schedule.roomId, status: schedule.status, providerUserId: schedule.providerUserId }
      },
      manager
    )
  }

  private async assertNoFutureAppointments(manager: EntityManager, scheduleId: string): Promise<void> {
    const count = await manager
      .getRepository(Appointment)
      .createQueryBuilder('appointment')
      .where('appointment.schedule_id = :scheduleId', { scheduleId })
      .andWhere('appointment.status IN (:...statuses)', { statuses: BLOCKING_STATUSES })
      .andWhere('appointment.ends_at > now()')
      .getCount()
    if (count > 0) throw new ConflictException(`The schedule has ${count} upcoming appointment(s); reschedule or cancel them first`)
  }

  /** Bloqueos transaccionales por hospital (no por sede), en orden fijo para no generar deadlocks. */
  private async lockParties(manager: EntityManager, tenantId: string, providerId: string, patientId?: string, roomId?: string): Promise<void> {
    const keys = [`appointment:provider:${tenantId}:${providerId}`]
    if (patientId) keys.push(`appointment:patient:${tenantId}:${patientId}`)
    if (roomId) keys.push(`appointment:room:${tenantId}:${roomId}`)
    for (const key of keys.sort()) await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key])
  }

  private async getOrFail(id: string, tenantId: string, facilityId: string, manager?: EntityManager): Promise<Appointment> {
    const repository = manager ? manager.getRepository(Appointment) : this.appointmentRepository
    const appointment = await repository.findOne({ where: { id, tenantId, facilityId } })
    if (!appointment) throw new NotFoundException('Appointment not found')
    return appointment
  }

  private async audit(
    manager: EntityManager,
    appointment: Appointment,
    actorUserId: string,
    action: 'CREATE' | 'UPDATE' | 'STATE_CHANGE',
    before: Record<string, unknown> | null,
    after: Record<string, unknown>
  ): Promise<void> {
    await this.auditService.record(
      {
        action,
        resourceType: 'appointment',
        resourceId: appointment.id,
        actorUserId,
        tenantId: appointment.tenantId,
        facilityId: appointment.facilityId,
        beforeSummary: before,
        afterSummary: { ...after, patientId: appointment.patientId }
      },
      manager
    )
  }

  private async assertProviderAssigned(providerId: string, tenantId: string, facilityId: string): Promise<void> {
    const membership = await this.membershipRepository.findOne({
      where: { userId: providerId, tenantId, status: 'active' }
    })
    if (!membership) throw new BadRequestException('Provider is not an active member of the tenant')

    const assignment = await this.facilityAssignmentRepository.findOne({
      where: { membershipId: membership.id, facilityId, status: 'active' }
    })
    if (!assignment) throw new BadRequestException('Provider is not assigned to the facility')
  }

  private assertFacility(facilityId: string): void {
    if (!facilityId) throw new ForbiddenException('An active facility context is required')
  }

  private parseFutureDate(value: string, field: string): Date {
    const date = this.parseDate(value, field)
    if (date.getTime() <= Date.now()) throw new BadRequestException(`${field} must be in the future`)
    return date
  }

  private parseDate(value: string, field: string): Date {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`${field} must be a valid date`)
    return date
  }

  private isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
  }
}
