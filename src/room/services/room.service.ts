import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_PROBE_MINUTES, ROOM_BLOCKING_APPOINTMENT_STATUSES } from '../constants/room.constants'
import { ChangeRoomStatusRequestDto, CreateRoomRequestDto, RoomQueryRequestDto, UpdateRoomRequestDto } from '../dto/request/room-request.dto'
import { RoomDetailResponseDto, RoomResponseDto, RoomStatusHistoryResponseDto } from '../dto/response/room-response.dto'
import { RoomActor } from '../interfaces/room.interface'
import { mapRoomDetail, mapRoomToDto, mapStatusHistory } from '../mapper/room-response.mapper'
import { RoomStatusHistory } from '../model/room-status-history.entity'
import { Room } from '../model/room.entity'

const isCode = (error: unknown, code: string): boolean => typeof error === 'object' && error !== null && 'code' in error && error.code === code

/**
 * Consultorios. La BD hace cumplir lo crítico (transiciones, motivo, vaciado previo a mantenimiento, asignaciones solo a
 * consultorios activos, sin cruces); aquí se validan los datos, se serializa el cambio de estado y se audita en la misma transacción.
 * Decisión: poner un consultorio en mantenimiento/inactivo con agendas activas o citas futuras asignadas se RECHAZA (409) con
 * la cantidad y los ids; no se reasigna automáticamente. Hay que mover o cancelar esas agendas/citas primero.
 */
@Injectable()
export class RoomService {
  constructor(
    @InjectRepository(Room) private readonly roomRepository: Repository<Room>,
    @InjectRepository(RoomStatusHistory) private readonly historyRepository: Repository<RoomStatusHistory>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateRoomRequestDto, actor: RoomActor): Promise<RoomResponseDto> {
    const code = dto.code.trim().toUpperCase()
    const name = dto.name.trim()
    if (!code || !name) throw new BadRequestException('code and name are required')
    try {
      const room = await this.auditService.audited(
        async manager => {
          if (dto.departmentId) await this.assertDepartment(manager, actor, dto.departmentId)
          const repository = manager.getRepository(Room)
          return repository.save(
            repository.create({
              tenantId: actor.tenantId,
              facilityId: actor.facilityId,
              departmentId: dto.departmentId ?? null,
              code,
              name,
              roomType: dto.roomType,
              floor: dto.floor?.trim() || null,
              location: dto.location?.trim() || null,
              capacity: dto.capacity ?? 1,
              equipment: this.cleanEquipment(dto.equipment),
              isAccessible: dto.isAccessible ?? false,
              accessibilityNotes: dto.accessibilityNotes?.trim() || null,
              status: 'active',
              statusChangedBy: actor.userId,
              createdBy: actor.userId
            })
          )
        },
        saved => ({
          action: 'CREATE',
          resourceType: 'room',
          resourceId: saved.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { code: saved.code, name: saved.name, roomType: saved.roomType, departmentId: saved.departmentId }
        })
      )
      return mapRoomToDto(await this.getOrFail(room.id, actor))
    } catch (error) {
      if (isCode((error as { driverError?: unknown }).driverError ?? error, '23505')) {
        throw new ConflictException('A room with that code already exists in this facility')
      }
      throw error
    }
  }

  async update(id: string, dto: UpdateRoomRequestDto, actor: RoomActor): Promise<RoomResponseDto> {
    await this.auditService.audited(
      async manager => {
        const room = await this.lockOrFail(manager, id, actor)
        const before = { name: room.name, roomType: room.roomType, departmentId: room.departmentId, capacity: room.capacity, isAccessible: room.isAccessible }
        if (dto.departmentId) await this.assertDepartment(manager, actor, dto.departmentId)
        if (dto.name !== undefined) room.name = dto.name.trim()
        if (!room.name) throw new BadRequestException('name cannot be empty')
        if (dto.roomType !== undefined) room.roomType = dto.roomType
        if (dto.departmentId !== undefined) room.departmentId = dto.departmentId
        if (dto.floor !== undefined) room.floor = dto.floor?.trim() || null
        if (dto.location !== undefined) room.location = dto.location?.trim() || null
        if (dto.capacity !== undefined) room.capacity = dto.capacity
        if (dto.equipment !== undefined) room.equipment = this.cleanEquipment(dto.equipment)
        if (dto.isAccessible !== undefined) room.isAccessible = dto.isAccessible
        if (dto.accessibilityNotes !== undefined) room.accessibilityNotes = dto.accessibilityNotes?.trim() || null
        await manager.getRepository(Room).save(room)
        return { before, room }
      },
      ({ before, room }) => ({
        action: 'UPDATE',
        resourceType: 'room',
        resourceId: room.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before,
        afterSummary: { name: room.name, roomType: room.roomType, departmentId: room.departmentId, capacity: room.capacity, isAccessible: room.isAccessible }
      })
    )
    return mapRoomToDto(await this.getOrFail(id, actor))
  }

  /**
   * Cambio de estado: fila bloqueada (FOR UPDATE), escritura condicionada al estado leído y, en la BD, transición válida,
   * motivo y vaciado previo. Una reserva simultánea en el consultorio espera o se rechaza por el bloqueo FOR SHARE del trigger.
   */
  async changeStatus(id: string, dto: ChangeRoomStatusRequestDto, actor: RoomActor): Promise<RoomResponseDto> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('A reason is required')
    let until: Date | null = null
    if (dto.until !== undefined) {
      if (dto.status !== 'maintenance') throw new BadRequestException('until is only valid for maintenance')
      until = new Date(dto.until)
      if (Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) throw new BadRequestException('until must be a future date')
    }
    await this.auditService.audited(
      async manager => {
        const room = await this.lockOrFail(manager, id, actor)
        if (room.status === dto.status) throw new ConflictException(`The room is already ${room.status}`)
        const result = await manager
          .createQueryBuilder()
          .update(Room)
          .set({ status: dto.status, statusReason: reason, statusUntil: until, statusChangedBy: actor.userId })
          .where('id = :id AND tenant_id = :tenantId AND status = :from', { id, tenantId: actor.tenantId, from: room.status })
          .execute()
        if (result.affected !== 1) throw new ConflictException('Room was modified concurrently; reload and try again')
        return room.status
      },
      from => ({
        action: 'STATE_CHANGE',
        resourceType: 'room',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: from },
        afterSummary: { status: dto.status, reason, until }
      })
    )
    return mapRoomToDto(await this.getOrFail(id, actor))
  }

  async findAll(query: RoomQueryRequestDto, actor: RoomActor): Promise<RoomResponseDto[]> {
    const builder = this.roomRepository
      .createQueryBuilder('room')
      .where('room.tenant_id = :tenantId AND room.facility_id = :facilityId', { tenantId: actor.tenantId, facilityId: actor.facilityId })
    if (query.roomType) builder.andWhere('room.room_type = :roomType', { roomType: query.roomType })
    if (query.status) builder.andWhere('room.status = :status', { status: query.status })
    if (query.departmentId) builder.andWhere('room.department_id = :departmentId', { departmentId: query.departmentId })
    if (query.search) builder.andWhere('(room.code ILIKE :search OR room.name ILIKE :search)', { search: `%${query.search.replace(/[%_\\]/g, '\\$&')}%` })
    if (query.availableAt) {
      const startsAt = new Date(query.availableAt)
      if (Number.isNaN(startsAt.getTime())) throw new BadRequestException('availableAt must be a valid date')
      const endsAt = new Date(startsAt.getTime() + (query.durationMinutes ?? DEFAULT_PROBE_MINUTES) * 60_000)
      builder
        .andWhere("room.status = 'active'")
        .andWhere(
          `NOT EXISTS (SELECT 1 FROM appointments a WHERE a.room_id = room.id AND a.tenant_id = room.tenant_id AND a.status IN (:...blocking)
             AND a.starts_at < :probeEnd AND a.ends_at > :probeStart)`,
          { blocking: [...ROOM_BLOCKING_APPOINTMENT_STATUSES], probeStart: startsAt, probeEnd: endsAt }
        )
    }
    return (await builder.orderBy('room.code', 'ASC').getMany()).map(mapRoomToDto)
  }

  async findOne(id: string, actor: RoomActor): Promise<RoomDetailResponseDto> {
    const room = await this.getOrFail(id, actor)
    const schedules: RoomDetailResponseDto['schedules'] = (
      await this.dataSource.query(
        `SELECT "id", "provider_user_id", "weekday", to_char("start_time", 'HH24:MI') AS "start_time", to_char("end_time", 'HH24:MI') AS "end_time", "slot_minutes"
         FROM "provider_schedules" WHERE "tenant_id" = $1 AND "room_id" = $2 AND "status" = 'active' ORDER BY "weekday", "start_time"`,
        [actor.tenantId, id]
      )
    ).map((row: Record<string, unknown>) => ({
      id: row.id as string,
      providerId: row.provider_user_id as string,
      weekday: Number(row.weekday),
      startTime: row.start_time as string,
      endTime: row.end_time as string,
      slotMinutes: Number(row.slot_minutes)
    }))
    const upcoming: RoomDetailResponseDto['upcomingAppointments'] = (
      await this.dataSource.query(
        `SELECT "id", "provider_user_id", "status", "starts_at", "ends_at" FROM "appointments"
         WHERE "tenant_id" = $1 AND "room_id" = $2 AND "status" = ANY($3::varchar[]) AND "ends_at" > now() ORDER BY "starts_at" LIMIT 20`,
        [actor.tenantId, id, [...ROOM_BLOCKING_APPOINTMENT_STATUSES]]
      )
    ).map((row: Record<string, unknown>) => ({
      id: row.id as string,
      providerId: row.provider_user_id as string,
      status: row.status as string,
      startsAt: row.starts_at as Date,
      endsAt: row.ends_at as Date
    }))
    return mapRoomDetail(room, schedules, upcoming)
  }

  async history(id: string, actor: RoomActor): Promise<RoomStatusHistoryResponseDto[]> {
    await this.getOrFail(id, actor)
    const rows = await this.historyRepository.find({ where: { tenantId: actor.tenantId, roomId: id }, order: { changedAt: 'ASC' } })
    return rows.map(mapStatusHistory)
  }

  /** Lectura con aislamiento por hospital Y sede. */
  async getOrFail(id: string, actor: RoomActor, manager?: EntityManager): Promise<Room> {
    const repository = manager ? manager.getRepository(Room) : this.roomRepository
    const room = await repository.findOne({ where: { id, tenantId: actor.tenantId, facilityId: actor.facilityId } })
    if (!room) throw new NotFoundException('Room not found')
    return room
  }

  private async lockOrFail(manager: EntityManager, id: string, actor: RoomActor): Promise<Room> {
    const room = await manager
      .getRepository(Room)
      .createQueryBuilder('room')
      .setLock('pessimistic_write')
      .where('room.id = :id AND room.tenant_id = :tenantId AND room.facility_id = :facilityId', { id, tenantId: actor.tenantId, facilityId: actor.facilityId })
      .getOne()
    if (!room) throw new NotFoundException('Room not found')
    return room
  }

  private async assertDepartment(manager: EntityManager, actor: RoomActor, departmentId: string): Promise<void> {
    const [row] = await manager.query('SELECT 1 FROM "departments" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [departmentId, actor.tenantId, actor.facilityId])
    if (!row) throw new BadRequestException('Department not found in this facility')
  }

  private cleanEquipment(equipment?: string[]): string[] {
    return [...new Set((equipment ?? []).map(item => item.trim()).filter(Boolean))]
  }
}
