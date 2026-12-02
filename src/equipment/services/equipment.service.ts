import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository, SelectQueryBuilder } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { MAX_EXPORT_ROWS, DEFAULT_PAGE_SIZE } from '../constants/equipment.constants'
import {
  ChangeEquipmentStatusRequestDto,
  CreateEquipmentRequestDto,
  DecommissionEquipmentRequestDto,
  EquipmentQueryRequestDto,
  MoveEquipmentRequestDto,
  TransferEquipmentRequestDto,
  UpdateEquipmentRequestDto
} from '../dto/request/equipment-request.dto'
import { EquipmentActor, EquipmentDepreciation, EquipmentDetail, EquipmentSummary } from '../interfaces/equipment.interface'
import { mapEquipment, mapEquipmentDetail } from '../mapper/equipment.mapper'
import { EquipmentHistory } from '../model/equipment-history.entity'
import { MedicalEquipment } from '../model/medical-equipment.entity'

type Row = Record<string, unknown>

/** Evita que Excel interprete una celda como fórmula (inyección CSV) y escapa comillas/separadores. */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const UNIQUE_SERIAL = 'uq_medical_equipment_serial'

/**
 * Equipos médicos. La BD hace cumplir lo crítico (código, máquina de estados, baja final, historial, traslados);
 * aquí se validan datos, se escribe con UPDATE condicional al estado leído y se audita en la misma transacción.
 * Los costos solo salen en el detalle, la depreciación y el CSV, y esas lecturas quedan auditadas.
 */
@Injectable()
export class EquipmentService {
  constructor(
    @InjectRepository(MedicalEquipment) private readonly repository: Repository<MedicalEquipment>,
    @InjectRepository(EquipmentHistory) private readonly historyRepository: Repository<EquipmentHistory>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateEquipmentRequestDto, actor: EquipmentActor): Promise<EquipmentDetail> {
    const residual = dto.residualValue ?? '0'
    if (Number(residual) > Number(dto.acquisitionCost)) throw new BadRequestException('El valor residual no puede ser mayor al valor de adquisición')
    if (dto.warrantyUntil && dto.warrantyUntil < dto.acquisitionDate)
      throw new BadRequestException('La garantía no puede vencer antes de la adquisición')
    try {
      const saved = await this.auditService.audited(
        async manager => {
          if (dto.roomId) await this.assertRoom(manager, actor.tenantId, actor.facilityId, dto.roomId)
          const repo = manager.getRepository(MedicalEquipment)
          return repo.save(
            repo.create({
              tenantId: actor.tenantId,
              facilityId: actor.facilityId,
              code: '',
              name: dto.name.trim(),
              brand: dto.brand.trim(),
              model: dto.model.trim(),
              serialNumber: dto.serialNumber.trim(),
              category: dto.category,
              riskClass: dto.riskClass,
              roomId: dto.roomId ?? null,
              locationNotes: dto.locationNotes?.trim() || null,
              acquisitionDate: dto.acquisitionDate,
              warrantyUntil: dto.warrantyUntil ?? null,
              usefulLifeMonths: dto.usefulLifeMonths,
              acquisitionCost: dto.acquisitionCost,
              residualValue: residual,
              supplierId: dto.supplierId ?? null,
              supplierName: dto.supplierName?.trim() || null,
              notes: dto.notes?.trim() || null,
              status: 'active',
              createdBy: actor.userId
            })
          )
        },
        row => ({
          action: 'CREATE',
          resourceType: 'medical_equipment',
          resourceId: row.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: {
            name: row.name,
            brand: row.brand,
            model: row.model,
            serialNumber: row.serialNumber,
            category: row.category,
            riskClass: row.riskClass
          }
        })
      )
      return mapEquipmentDetail(await this.getOrFail(saved.id, actor))
    } catch (error) {
      this.rethrowUnique(error)
      throw error
    }
  }

  async update(id: string, dto: UpdateEquipmentRequestDto, actor: EquipmentActor): Promise<EquipmentDetail> {
    try {
      await this.auditService.audited(
        async manager => {
          const e = await this.lockOrFail(manager, id, actor)
          if (e.status === 'decommissioned') throw new ConflictException('El equipo está dado de baja y ya no puede modificarse')
          const before = { name: e.name, brand: e.brand, model: e.model, serialNumber: e.serialNumber, category: e.category, riskClass: e.riskClass }
          const patch: Partial<MedicalEquipment> = {}
          const text = (key: 'name' | 'brand' | 'model' | 'serialNumber', value?: string): void => {
            if (value === undefined) return
            if (!value.trim()) throw new BadRequestException(`${key} no puede estar vacío`)
            patch[key] = value.trim()
          }
          text('name', dto.name)
          text('brand', dto.brand)
          text('model', dto.model)
          text('serialNumber', dto.serialNumber)
          if (dto.category !== undefined) patch.category = dto.category
          if (dto.riskClass !== undefined) patch.riskClass = dto.riskClass
          if (dto.acquisitionDate !== undefined) patch.acquisitionDate = dto.acquisitionDate
          if (dto.warrantyUntil !== undefined) patch.warrantyUntil = dto.warrantyUntil
          if (dto.usefulLifeMonths !== undefined) patch.usefulLifeMonths = dto.usefulLifeMonths
          if (dto.acquisitionCost !== undefined) patch.acquisitionCost = dto.acquisitionCost
          if (dto.residualValue !== undefined) patch.residualValue = dto.residualValue
          if (dto.supplierId !== undefined) patch.supplierId = dto.supplierId
          if (dto.supplierName !== undefined) patch.supplierName = dto.supplierName?.trim() || null
          if (dto.locationNotes !== undefined) patch.locationNotes = dto.locationNotes?.trim() || null
          if (dto.notes !== undefined) patch.notes = dto.notes?.trim() || null
          if (Object.keys(patch).length === 0) throw new BadRequestException('No hay cambios para aplicar')
          await manager.getRepository(MedicalEquipment).update({ id, tenantId: actor.tenantId, facilityId: actor.facilityId }, patch)
          return { before, fields: Object.keys(patch) }
        },
        ({ before, fields }) => ({
          action: 'UPDATE',
          resourceType: 'medical_equipment',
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
    return mapEquipmentDetail(await this.getOrFail(id, actor))
  }

  /** Cambio de estado (activo, en mantenimiento, fuera de servicio) con UPDATE condicional al estado leído. */
  async changeStatus(id: string, dto: ChangeEquipmentStatusRequestDto, actor: EquipmentActor): Promise<EquipmentSummary> {
    const reason = dto.reason?.trim() || null
    if (dto.status === 'out_of_service' && !reason) throw new BadRequestException('Dejar un equipo fuera de servicio exige un motivo')
    return this.transition(id, dto.status, reason, actor)
  }

  async decommission(id: string, dto: DecommissionEquipmentRequestDto, actor: EquipmentActor): Promise<EquipmentSummary> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('La baja exige un motivo')
    return this.transition(id, 'decommissioned', reason, actor)
  }

  private async transition(id: string, to: string, reason: string | null, actor: EquipmentActor): Promise<EquipmentSummary> {
    await this.auditService.audited(
      async manager => {
        const e = await this.lockOrFail(manager, id, actor)
        if (e.status === 'decommissioned') throw new ConflictException('El equipo está dado de baja (estado final)')
        if (e.status === to) throw new ConflictException(`El equipo ya está en estado ${e.status}`)
        const result = await manager
          .createQueryBuilder()
          .update(MedicalEquipment)
          .set({ status: to as MedicalEquipment['status'], changeReason: reason, changedBy: actor.userId })
          .where('id = :id AND tenant_id = :tenantId AND status = :from', { id, tenantId: actor.tenantId, from: e.status })
          .execute()
        if (result.affected !== 1) throw new ConflictException('El equipo fue modificado por otra operación; recarga e intenta de nuevo')
        return e.status
      },
      from => ({
        action: 'STATE_CHANGE',
        resourceType: 'medical_equipment',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: from },
        afterSummary: { status: to, reason }
      })
    )
    return mapEquipment(await this.getOrFail(id, actor))
  }

  /** Cambia el consultorio dentro de la sede (queda en el historial). */
  async move(id: string, dto: MoveEquipmentRequestDto, actor: EquipmentActor): Promise<EquipmentSummary> {
    await this.auditService.audited(
      async manager => {
        const e = await this.lockOrFail(manager, id, actor)
        if (e.status === 'decommissioned') throw new ConflictException('El equipo está dado de baja (estado final)')
        const roomId = dto.roomId ?? null
        if (roomId === e.roomId) throw new ConflictException('El equipo ya está en ese consultorio')
        if (roomId) await this.assertRoom(manager, actor.tenantId, actor.facilityId, roomId)
        await manager
          .createQueryBuilder()
          .update(MedicalEquipment)
          .set({ roomId, changeReason: dto.reason?.trim() || null, changedBy: actor.userId })
          .where('id = :id AND tenant_id = :tenantId AND status = :st', { id, tenantId: actor.tenantId, st: e.status })
          .execute()
        return { from: e.roomId, to: roomId }
      },
      ({ from, to }) => ({
        action: 'UPDATE',
        resourceType: 'medical_equipment',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { roomId: from },
        afterSummary: { roomId: to }
      })
    )
    return mapEquipment(await this.getOrFail(id, actor))
  }

  /** Traslado a otra sede del mismo hospital: el actor debe tener acceso activo a la sede destino. */
  async transfer(id: string, dto: TransferEquipmentRequestDto, actor: EquipmentActor): Promise<EquipmentSummary> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El traslado exige un motivo')
    if (dto.toFacilityId === actor.facilityId) throw new BadRequestException('La sede de destino debe ser distinta a la actual')
    await this.auditService.audited(
      async manager => {
        const e = await this.lockOrFail(manager, id, actor)
        const [dest] = await manager.query(
          `SELECT f."id" FROM "facilities" f
           JOIN "facility_assignments" fa ON fa."facility_id" = f."id" AND fa."status" = 'active'
           JOIN "memberships" m ON m."id" = fa."membership_id" AND m."user_id" = $3 AND m."tenant_id" = $1 AND m."status" = 'active'
           WHERE f."id" = $2 AND f."tenant_id" = $1 AND f."status" = 'active'`,
          [actor.tenantId, dto.toFacilityId, actor.userId]
        )
        if (!dest) throw new BadRequestException('La sede de destino no existe, está inactiva o no tienes acceso a ella')
        if (dto.toRoomId) await this.assertRoom(manager, actor.tenantId, dto.toFacilityId, dto.toRoomId)
        const result = await manager
          .createQueryBuilder()
          .update(MedicalEquipment)
          .set({ facilityId: dto.toFacilityId, roomId: dto.toRoomId ?? null, changeReason: reason, changedBy: actor.userId })
          .where('id = :id AND tenant_id = :tenantId AND facility_id = :fid AND status = :st', {
            id,
            tenantId: actor.tenantId,
            fid: actor.facilityId,
            st: e.status
          })
          .execute()
        if (result.affected !== 1) throw new ConflictException('El equipo fue modificado por otra operación; recarga e intenta de nuevo')
      },
      () => [
        {
          action: 'STATE_CHANGE',
          resourceType: 'medical_equipment',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          beforeSummary: { facilityId: actor.facilityId },
          afterSummary: { facilityId: dto.toFacilityId, roomId: dto.toRoomId ?? null, reason, event: 'transfer' }
        }
      ]
    )
    // Tras el traslado el equipo ya no pertenece a la sede activa del actor.
    const [row] = await this.dataSource.query('SELECT "id" FROM "medical_equipment" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    const moved = await this.repository.findOne({ where: { id: row.id, tenantId: actor.tenantId } })
    return mapEquipment(moved as MedicalEquipment)
  }

  async findAll(query: EquipmentQueryRequestDto, actor: EquipmentActor): Promise<EquipmentSummary[]> {
    const builder = this.filtered(query, actor)
      .orderBy('e.code', 'ASC')
      .take(query.limit ?? DEFAULT_PAGE_SIZE)
      .skip(query.offset ?? 0)
    return (await builder.getMany()).map(mapEquipment)
  }

  async findOne(id: string, actor: EquipmentActor): Promise<EquipmentDetail> {
    const e = await this.getOrFail(id, actor)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'medical_equipment',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { code: e.code, includes: 'costs' }
    })
    return mapEquipmentDetail(e)
  }

  async history(id: string, actor: EquipmentActor): Promise<EquipmentHistory[]> {
    await this.getOrFail(id, actor)
    return this.historyRepository.find({ where: { tenantId: actor.tenantId, equipmentId: id }, order: { changedAt: 'ASC' } })
  }

  /** Depreciación lineal: (costo - residual) / vida útil por mes completo transcurrido, topada en lo depreciable. Se detiene en la baja. */
  async depreciation(id: string, asOf: string | undefined, actor: EquipmentActor): Promise<EquipmentDepreciation> {
    await this.getOrFail(id, actor)
    const [r]: Row[] = await this.dataSource.query(
      `WITH base AS (
         SELECT e.*, LEAST(COALESCE($3::date, current_date),
                  CASE WHEN e."status" = 'decommissioned' THEN e."status_changed_at"::date ELSE 'infinity'::date END) AS cutoff
         FROM "medical_equipment" e WHERE e."id" = $1 AND e."tenant_id" = $2),
       calc AS (
         SELECT b.*, (b."acquisition_cost" - b."residual_value") AS depreciable,
                GREATEST(0, (extract(year FROM age(b.cutoff, b."acquisition_date")) * 12 + extract(month FROM age(b.cutoff, b."acquisition_date")))::int) AS months
         FROM base b)
       SELECT "id", "code", cutoff::text AS cutoff, "acquisition_date"::text AS acq, "useful_life_months", "acquisition_cost"::text AS cost, "residual_value"::text AS residual,
              depreciable::text AS depreciable, round(depreciable / "useful_life_months", 4)::text AS monthly, months,
              round(LEAST(depreciable, depreciable * LEAST(months, "useful_life_months") / "useful_life_months"), 2)::text AS accumulated,
              ("acquisition_cost" - round(LEAST(depreciable, depreciable * LEAST(months, "useful_life_months") / "useful_life_months"), 2))::text AS book,
              (months >= "useful_life_months") AS full
       FROM calc`,
      [id, actor.tenantId, asOf ?? null]
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'medical_equipment',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { report: 'depreciation', asOf: r.cutoff }
    })
    return {
      equipmentId: r.id as string,
      code: r.code as string,
      asOf: r.cutoff as string,
      cutoffDate: r.cutoff as string,
      acquisitionDate: r.acq as string,
      usefulLifeMonths: Number(r.useful_life_months),
      acquisitionCost: r.cost as string,
      residualValue: r.residual as string,
      depreciableAmount: r.depreciable as string,
      monthlyDepreciation: r.monthly as string,
      monthsElapsed: Number(r.months),
      accumulatedDepreciation: r.accumulated as string,
      bookValue: r.book as string,
      fullyDepreciated: Boolean(r.full)
    }
  }

  async exportCsv(query: EquipmentQueryRequestDto, actor: EquipmentActor): Promise<{ csv: string; rows: number }> {
    const rows = await this.filtered(query, actor).orderBy('e.code', 'ASC').take(MAX_EXPORT_ROWS).getMany()
    const header = [
      'code',
      'name',
      'brand',
      'model',
      'serial_number',
      'category',
      'risk_class',
      'status',
      'room_id',
      'acquisition_date',
      'warranty_until',
      'useful_life_months',
      'acquisition_cost',
      'residual_value',
      'supplier_name'
    ]
    const body = rows.map(e =>
      [
        e.code,
        e.name,
        e.brand,
        e.model,
        e.serialNumber,
        e.category,
        e.riskClass,
        e.status,
        e.roomId,
        e.acquisitionDate,
        e.warrantyUntil,
        e.usefulLifeMonths,
        e.acquisitionCost,
        e.residualValue,
        e.supplierName
      ]
        .map(csvCell)
        .join(',')
    )
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'medical_equipment',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { rows: rows.length, filters: { ...query } }
    })
    return { csv: [header.join(','), ...body].join('\n') + '\n', rows: rows.length }
  }

  private filtered(query: EquipmentQueryRequestDto, actor: EquipmentActor): SelectQueryBuilder<MedicalEquipment> {
    const b = this.repository
      .createQueryBuilder('e')
      .where('e.tenant_id = :tenantId AND e.facility_id = :facilityId', { tenantId: actor.tenantId, facilityId: actor.facilityId })
    if (query.status) b.andWhere('e.status = :status', { status: query.status })
    if (query.category) b.andWhere('e.category = :category', { category: query.category })
    if (query.riskClass) b.andWhere('e.risk_class = :riskClass', { riskClass: query.riskClass })
    if (query.roomId) b.andWhere('e.room_id = :roomId', { roomId: query.roomId })
    if (query.acquiredFrom) b.andWhere('e.acquisition_date >= :acqFrom', { acqFrom: query.acquiredFrom })
    if (query.acquiredTo) b.andWhere('e.acquisition_date <= :acqTo', { acqTo: query.acquiredTo })
    if (query.warrantyExpiringInDays !== undefined)
      b.andWhere(`e.warranty_until IS NOT NULL AND e.warranty_until >= current_date AND e.warranty_until <= current_date + :wd::int`, {
        wd: query.warrantyExpiringInDays
      })
    if (query.search)
      b.andWhere('(e.code ILIKE :s OR e.name ILIKE :s OR e.brand ILIKE :s OR e.model ILIKE :s OR e.serial_number ILIKE :s)', {
        s: `%${query.search.replace(/[%_\\]/g, '\\$&')}%`
      })
    return b
  }

  /** Lectura con aislamiento por hospital Y sede. */
  async getOrFail(id: string, actor: EquipmentActor): Promise<MedicalEquipment> {
    const e = await this.repository.findOne({ where: { id, tenantId: actor.tenantId, facilityId: actor.facilityId } })
    if (!e) throw new NotFoundException('Equipo no encontrado')
    return e
  }

  private async lockOrFail(manager: EntityManager, id: string, actor: EquipmentActor): Promise<MedicalEquipment> {
    const e = await manager
      .getRepository(MedicalEquipment)
      .createQueryBuilder('e')
      .setLock('pessimistic_write')
      .where('e.id = :id AND e.tenant_id = :tenantId AND e.facility_id = :facilityId', { id, tenantId: actor.tenantId, facilityId: actor.facilityId })
      .getOne()
    if (!e) throw new NotFoundException('Equipo no encontrado')
    return e
  }

  private async assertRoom(manager: EntityManager, tenantId: string, facilityId: string, roomId: string): Promise<void> {
    const [row] = await manager.query('SELECT 1 FROM "rooms" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
      roomId,
      tenantId,
      facilityId
    ])
    if (!row) throw new BadRequestException('El consultorio no existe en la sede indicada')
  }

  private rethrowUnique(error: unknown): void {
    const driver = (error as { driverError?: { code?: string; constraint?: string } }).driverError
    if (driver?.code === '23505' && driver.constraint === UNIQUE_SERIAL)
      throw new ConflictException('Ya existe un equipo con esa marca, modelo y serie en el hospital')
  }
}
