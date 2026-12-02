import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_PAGE_SIZE } from '../constants/service-config.constants'
import {
  ChangeServiceStatusRequestDto,
  CreateServiceRequestDto,
  ScheduleSlotRequestDto,
  ServiceQueryRequestDto,
  SetScheduleRequestDto,
  UpdateServiceRequestDto
} from '../dto/request/service-config-request.dto'
import { ServiceConfigActor, ServiceDetail, ServiceSummary } from '../interfaces/service-config.interface'
import { mapService, mapServiceDetail } from '../mapper/service-config.mapper'
import { HospitalServiceHistory } from '../model/hospital-service-history.entity'
import { HospitalServiceSchedule } from '../model/hospital-service-schedule.entity'
import { HospitalService } from '../model/hospital-service.entity'

const UNIQUE_MESSAGES: Record<string, string> = {
  uq_hospital_services_name: 'Ya existe un servicio con ese nombre en la sede',
  uq_hospital_services_reps: 'Ya existe un servicio con ese código REPS en la sede'
}

/**
 * Servicios habilitados por sede. La BD hace cumplir lo crítico (no se borran, inactivar exige motivo, hospital/sede inmutables,
 * historial inmutable, horarios sin solapes); aquí se valida, se escribe con UPDATE condicional al estado leído y se audita en la misma transacción.
 */
@Injectable()
export class HospitalServiceService {
  constructor(
    @InjectRepository(HospitalService) private readonly repository: Repository<HospitalService>,
    @InjectRepository(HospitalServiceSchedule) private readonly scheduleRepository: Repository<HospitalServiceSchedule>,
    @InjectRepository(HospitalServiceHistory) private readonly historyRepository: Repository<HospitalServiceHistory>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateServiceRequestDto, actor: ServiceConfigActor): Promise<ServiceDetail> {
    if (dto.schedule) this.assertSlots(dto.schedule)
    try {
      const saved = await this.auditService.audited(
        async manager => {
          const repo = manager.getRepository(HospitalService)
          const row = await repo.save(
            repo.create({
              tenantId: actor.tenantId,
              facilityId: actor.facilityId,
              serviceType: dto.serviceType,
              name: dto.name.trim(),
              repsCode: dto.repsCode?.trim().toUpperCase() || null,
              status: 'active',
              capacity: dto.capacity ?? null,
              requiresAuthorization: dto.requiresAuthorization ?? false,
              platformModule: dto.platformModule ?? null,
              notes: dto.notes?.trim() || null,
              createdBy: actor.userId
            })
          )
          if (dto.schedule?.length) await this.writeSlots(manager, actor, row.id, dto.schedule)
          return row
        },
        row => ({
          action: 'CREATE',
          resourceType: 'hospital_service',
          resourceId: row.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { serviceType: row.serviceType, name: row.name, repsCode: row.repsCode }
        })
      )
      return this.findOne(saved.id, actor)
    } catch (error) {
      this.rethrowUnique(error)
      throw error
    }
  }

  async update(id: string, dto: UpdateServiceRequestDto, actor: ServiceConfigActor): Promise<ServiceDetail> {
    try {
      await this.auditService.audited(
        async manager => {
          const s = await this.lockOrFail(manager, id, actor)
          if (s.status === 'inactive') throw new ConflictException('El servicio está inactivo; reactívalo antes de modificarlo')
          const patch: Partial<HospitalService> = {}
          if (dto.name !== undefined) {
            if (!dto.name.trim()) throw new BadRequestException('El nombre no puede estar vacío')
            patch.name = dto.name.trim()
          }
          if (dto.repsCode !== undefined) patch.repsCode = dto.repsCode?.trim().toUpperCase() || null
          if (dto.capacity !== undefined) patch.capacity = dto.capacity
          if (dto.requiresAuthorization !== undefined) patch.requiresAuthorization = dto.requiresAuthorization
          if (dto.platformModule !== undefined) patch.platformModule = dto.platformModule
          if (dto.notes !== undefined) patch.notes = dto.notes?.trim() || null
          if (Object.keys(patch).length === 0) throw new BadRequestException('No hay cambios para aplicar')
          const before = {
            name: s.name,
            repsCode: s.repsCode,
            capacity: s.capacity,
            requiresAuthorization: s.requiresAuthorization,
            platformModule: s.platformModule
          }
          const result = await manager
            .createQueryBuilder()
            .update(HospitalService)
            .set({ ...patch, changeReason: dto.reason?.trim() || null, changedBy: actor.userId })
            .where('id = :id AND tenant_id = :tenantId AND facility_id = :fid AND status = :st', {
              id,
              tenantId: actor.tenantId,
              fid: actor.facilityId,
              st: s.status
            })
            .execute()
          if (result.affected !== 1) throw new ConflictException('El servicio fue modificado por otra operación; recarga e intenta de nuevo')
          return { before, fields: Object.keys(patch) }
        },
        ({ before, fields }) => ({
          action: 'UPDATE',
          resourceType: 'hospital_service',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          beforeSummary: before,
          afterSummary: { fields }
        })
      )
    } catch (error) {
      this.rethrowUnique(error)
      throw error
    }
    return this.findOne(id, actor)
  }

  async changeStatus(id: string, dto: ChangeServiceStatusRequestDto, actor: ServiceConfigActor): Promise<ServiceSummary> {
    const reason = dto.reason?.trim() || null
    if (dto.status === 'inactive' && !reason) throw new BadRequestException('Inactivar un servicio exige un motivo')
    await this.auditService.audited(
      async manager => {
        const s = await this.lockOrFail(manager, id, actor)
        if (s.status === dto.status) throw new ConflictException(`El servicio ya está ${s.status === 'active' ? 'activo' : 'inactivo'}`)
        const result = await manager
          .createQueryBuilder()
          .update(HospitalService)
          .set({ status: dto.status, changeReason: reason, changedBy: actor.userId })
          .where('id = :id AND tenant_id = :tenantId AND facility_id = :fid AND status = :st', {
            id,
            tenantId: actor.tenantId,
            fid: actor.facilityId,
            st: s.status
          })
          .execute()
        if (result.affected !== 1) throw new ConflictException('El servicio fue modificado por otra operación; recarga e intenta de nuevo')
        return s.status
      },
      from => ({
        action: 'STATE_CHANGE',
        resourceType: 'hospital_service',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: from },
        afterSummary: { status: dto.status, reason }
      })
    )
    return mapService(await this.getOrFail(id, actor))
  }

  /** Reemplaza todo el horario del servicio de forma atómica (borra y reinserta con el servicio bloqueado). */
  async setSchedule(id: string, dto: SetScheduleRequestDto, actor: ServiceConfigActor): Promise<ServiceDetail> {
    this.assertSlots(dto.slots)
    await this.auditService.audited(
      async manager => {
        const s = await this.lockOrFail(manager, id, actor)
        if (s.status === 'inactive') throw new ConflictException('El servicio está inactivo; reactívalo antes de modificar su horario')
        const previous = await manager.getRepository(HospitalServiceSchedule).count({ where: { serviceId: id, tenantId: actor.tenantId } })
        await manager.getRepository(HospitalServiceSchedule).delete({ serviceId: id, tenantId: actor.tenantId })
        await this.writeSlots(manager, actor, id, dto.slots)
        await manager.getRepository(HospitalServiceHistory).insert({
          tenantId: actor.tenantId,
          serviceId: id,
          eventType: 'updated',
          snapshot: { schedule: dto.slots.map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt, closesAt })) },
          reason: dto.reason?.trim() || 'Cambio de horario',
          changedBy: actor.userId
        })
        return previous
      },
      previous => ({
        action: 'UPDATE',
        resourceType: 'hospital_service_schedule',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { slots: previous },
        afterSummary: { slots: dto.slots.length }
      })
    )
    return this.findOne(id, actor)
  }

  async findAll(query: ServiceQueryRequestDto, actor: ServiceConfigActor): Promise<ServiceSummary[]> {
    const builder = this.repository
      .createQueryBuilder('s')
      .where('s.tenant_id = :tenantId AND s.facility_id = :facilityId', { tenantId: actor.tenantId, facilityId: actor.facilityId })
    if (query.status) builder.andWhere('s.status = :status', { status: query.status })
    if (query.serviceType) builder.andWhere('s.service_type = :type', { type: query.serviceType })
    if (query.platformModule) builder.andWhere('s.platform_module = :module', { module: query.platformModule })
    if (query.search?.trim()) {
      builder.andWhere('(s.name ILIKE :q OR s.reps_code ILIKE :q)', { q: `%${query.search.trim().replace(/[%_\\]/g, '\\$&')}%` })
    }
    const rows = await builder
      .orderBy('s.name', 'ASC')
      .take(query.limit ?? DEFAULT_PAGE_SIZE)
      .skip(query.offset ?? 0)
      .getMany()
    return rows.map(mapService)
  }

  async findOne(id: string, actor: ServiceConfigActor): Promise<ServiceDetail> {
    const s = await this.getOrFail(id, actor)
    const schedule = await this.scheduleRepository.find({ where: { tenantId: actor.tenantId, serviceId: id } })
    schedule.sort((a, b) => a.weekday - b.weekday || a.opensAt.localeCompare(b.opensAt))
    return mapServiceDetail(s, schedule)
  }

  async history(id: string, actor: ServiceConfigActor): Promise<HospitalServiceHistory[]> {
    await this.getOrFail(id, actor)
    return this.historyRepository.find({ where: { tenantId: actor.tenantId, serviceId: id }, order: { changedAt: 'ASC' } })
  }

  private assertSlots(slots: ScheduleSlotRequestDto[]): void {
    for (const slot of slots) {
      if (slot.opensAt >= slot.closesAt) throw new BadRequestException('La hora de apertura debe ser anterior a la de cierre')
    }
  }

  private async writeSlots(manager: EntityManager, actor: ServiceConfigActor, serviceId: string, slots: ScheduleSlotRequestDto[]): Promise<void> {
    if (!slots.length) return
    await manager
      .getRepository(HospitalServiceSchedule)
      .insert(slots.map(slot => ({ tenantId: actor.tenantId, serviceId, weekday: slot.weekday, opensAt: slot.opensAt, closesAt: slot.closesAt })))
  }

  private async getOrFail(id: string, actor: ServiceConfigActor): Promise<HospitalService> {
    const s = await this.repository.findOne({ where: { id, tenantId: actor.tenantId, facilityId: actor.facilityId } })
    if (!s) throw new NotFoundException('Servicio no encontrado')
    return s
  }

  private async lockOrFail(manager: EntityManager, id: string, actor: ServiceConfigActor): Promise<HospitalService> {
    const s = await manager
      .getRepository(HospitalService)
      .createQueryBuilder('s')
      .setLock('pessimistic_write')
      .where('s.id = :id AND s.tenant_id = :tenantId AND s.facility_id = :fid', { id, tenantId: actor.tenantId, fid: actor.facilityId })
      .getOne()
    if (!s) throw new NotFoundException('Servicio no encontrado')
    return s
  }

  private rethrowUnique(error: unknown): void {
    const driver = (error as { driverError?: { code?: string; constraint?: string } }).driverError
    if (driver?.code === '23505' && driver.constraint && UNIQUE_MESSAGES[driver.constraint])
      throw new ConflictException(UNIQUE_MESSAGES[driver.constraint])
  }
}
