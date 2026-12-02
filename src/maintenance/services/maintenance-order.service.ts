import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_PAGE_SIZE, ORDER_CODE_SCOPE } from '../constants/maintenance.constants'
import {
  AddChecklistItemRequestDto,
  AddPartRequestDto,
  CancelOrderRequestDto,
  CompleteOrderRequestDto,
  CreateCorrectiveOrderRequestDto,
  GeneratePreventiveRequestDto,
  OrderQueryRequestDto,
  ScheduleOrderRequestDto,
  UpdateChecklistItemRequestDto,
  UpdateOrderRequestDto
} from '../dto/request/maintenance-request.dto'
import { MaintenanceActor } from '../interfaces/maintenance.interface'
import { camelize, isoDate, ORDER_NUMERIC, rethrowDb, rowsOf } from '../utils/row.util'

type Row = Record<string, unknown>

const NEXT_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value") VALUES ($1, $2, 'all', 1)
  ON CONFLICT ("tenant_id", "scope", "period") DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

const STATUS_LABEL: Record<string, string> = {
  requested: 'solicitada',
  scheduled: 'programada',
  in_progress: 'en curso',
  completed: 'completada',
  cancelled: 'cancelada'
}

export function mapOrder(row: Row): Record<string, unknown> {
  const order = camelize(row, ORDER_NUMERIC)
  order.dueOn = isoDate(order.dueOn)
  return order
}

const COST_KEYS = ['laborCost', 'externalCost', 'partsCost', 'totalCost', 'approvedTotal']

/** Quita los costos (la persona que solicita no los ve). */
export function withoutCosts(order: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(order).filter(([key]) => !COST_KEYS.includes(key)))
}

/**
 * Órdenes de mantenimiento. Las transiciones son UPDATE condicionados al estado leído (sin check-then-act); la máquina de
 * estados, los costos, la inactividad, el estado del equipo, la aprobación y el historial los hace cumplir la BD (triggers).
 */
@Injectable()
export class MaintenanceOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  private async nextCode(manager: EntityManager, tenantId: string): Promise<string> {
    const [{ last_value: value }] = await manager.query(NEXT_NUMBER_SQL, [tenantId, ORDER_CODE_SCOPE])
    return `MNT-${String(value).padStart(6, '0')}`
  }

  private async insertChecklist(
    manager: EntityManager,
    tenantId: string,
    orderId: string,
    items: Array<{ description: string; isRequired?: boolean }>,
    from = 1
  ): Promise<void> {
    let position = from
    for (const item of items) {
      await manager.query(
        'INSERT INTO "maintenance_order_checklist" ("tenant_id","order_id","position","description","is_required") VALUES ($1,$2,$3,$4,$5)',
        [tenantId, orderId, position++, item.description, item.isRequired ?? true]
      )
    }
  }

  private async assertAssignee(manager: EntityManager, actor: MaintenanceActor, userId: string): Promise<void> {
    const [member] = await manager.query(`SELECT 1 FROM "memberships" WHERE "user_id" = $1 AND "tenant_id" = $2 AND "status" = 'active'`, [
      userId,
      actor.tenantId
    ])
    if (!member) throw new BadRequestException('El técnico asignado no es un usuario activo de este hospital')
  }

  private async loadOrFail(manager: EntityManager | DataSource, id: string, actor: MaintenanceActor, lock = false): Promise<Row> {
    const [row]: Row[] = await manager.query(
      `SELECT * FROM "maintenance_orders" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3${lock ? ' FOR UPDATE' : ''}`,
      [id, actor.tenantId, actor.facilityId]
    )
    if (!row) throw new NotFoundException('Orden de mantenimiento no encontrada')
    return row
  }

  // ── Creación ─────────────────────────────────────────────────────────────

  /** Solicitud correctiva: cualquier persona con `maintenance:request`. */
  async requestCorrective(dto: CreateCorrectiveOrderRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const title = dto.title.trim()
    if (!title) throw new BadRequestException('El título es obligatorio')
    try {
      const row = await this.auditService.audited(
        async manager => {
          const [equipment] = await manager.query(
            'SELECT "code" FROM "medical_equipment" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
            [dto.equipmentId, actor.tenantId, actor.facilityId]
          )
          if (!equipment) throw new NotFoundException('Equipo no encontrado en esta sede')
          const code = await this.nextCode(manager, actor.tenantId)
          const [created] = await manager.query(
            `INSERT INTO "maintenance_orders" ("tenant_id","facility_id","code","equipment_id","order_type","priority","title","description","requires_downtime","requested_by")
             VALUES ($1,$2,$3,$4,'corrective',$5,$6,$7,$8,$9) RETURNING *`,
            [
              actor.tenantId,
              actor.facilityId,
              code,
              dto.equipmentId,
              dto.priority ?? 'medium',
              title,
              dto.description?.trim() || null,
              dto.requiresDowntime ?? true,
              actor.userId
            ]
          )
          return created as Row
        },
        created => ({
          action: 'CREATE',
          resourceType: 'maintenance_order',
          resourceId: String(created.id),
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { code: created.code, orderType: 'corrective', equipmentId: dto.equipmentId, priority: created.priority }
        })
      )
      return mapOrder(row)
    } catch (error) {
      return rethrowDb(error)
    }
  }

  /**
   * Genera las órdenes preventivas de los planes vencidos. Idempotente: la BD admite una sola orden abierta por plan y una sola
   * por (plan, fecha de vencimiento); repetir o ejecutar en simultáneo no duplica.
   */
  async generatePreventive(
    dto: GeneratePreventiveRequestDto,
    actor: MaintenanceActor
  ): Promise<{ asOf: string; generated: Array<{ id: string; code: string; planId: string }>; skipped: number }> {
    const asOf = dto.asOf ?? new Date().toISOString().slice(0, 10)
    try {
      const result = await this.auditService.audited(
        async manager => {
          const plans: Row[] = await manager.query(
            `SELECT p.* , (SELECT s."status" = 'active' FROM "suppliers" s WHERE s."id" = p."supplier_id") AS "supplier_active"
               FROM "maintenance_plans" p JOIN "medical_equipment" e ON e."id" = p."equipment_id"
              WHERE p."tenant_id" = $1 AND p."facility_id" = $2 AND p."status" = 'active' AND p."next_due_on" <= $3 AND e."status" <> 'decommissioned'
                AND NOT EXISTS (SELECT 1 FROM "maintenance_orders" o WHERE o."plan_id" = p."id" AND (o."status" IN ('requested','scheduled','in_progress') OR o."due_on" = p."next_due_on"))
              ORDER BY p."next_due_on", p."id"`,
            [actor.tenantId, actor.facilityId, asOf]
          )
          const generated: Array<{ id: string; code: string; planId: string }> = []
          for (const plan of plans) {
            const code = await this.nextCode(manager, actor.tenantId)
            const inserted: Row[] = await manager.query(
              `INSERT INTO "maintenance_orders" ("tenant_id","facility_id","code","equipment_id","plan_id","order_type","priority","title","description","due_on","requires_downtime","supplier_id","requested_by")
               VALUES ($1,$2,$3,$4,$5,'preventive','medium',$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING "id","code"`,
              [
                actor.tenantId,
                actor.facilityId,
                code,
                plan.equipment_id,
                plan.id,
                plan.name,
                plan.description,
                plan.next_due_on,
                plan.requires_downtime,
                plan.supplier_active ? plan.supplier_id : null,
                actor.userId
              ]
            )
            if (!inserted.length) continue
            const items = (plan.checklist as Array<{ description: string; isRequired?: boolean }>) ?? []
            await this.insertChecklist(manager, actor.tenantId, String(inserted[0].id), items)
            generated.push({ id: String(inserted[0].id), code: String(inserted[0].code), planId: String(plan.id) })
          }
          return { asOf, generated, skipped: plans.length - generated.length }
        },
        result => ({
          action: 'CREATE',
          resourceType: 'maintenance_order',
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { generatedPreventive: result.generated.length, asOf, codes: result.generated.map(g => g.code).slice(0, 50) }
        })
      )
      return result
    } catch (error) {
      return rethrowDb(error)
    }
  }

  // ── Lectura ──────────────────────────────────────────────────────────────

  async list(
    query: OrderQueryRequestDto,
    actor: MaintenanceActor,
    onlyMine = false
  ): Promise<{ items: Array<Record<string, unknown>>; total: number; page: number; pageSize: number }> {
    const params: unknown[] = [actor.tenantId, actor.facilityId]
    let where = 'o."tenant_id" = $1 AND o."facility_id" = $2'
    if (onlyMine) where += ` AND o."requested_by" = $${params.push(actor.userId)}`
    if (query.status) where += ` AND o."status" = $${params.push(query.status)}`
    if (query.orderType) where += ` AND o."order_type" = $${params.push(query.orderType)}`
    if (query.equipmentId) where += ` AND o."equipment_id" = $${params.push(query.equipmentId)}`
    if (query.from) where += ` AND o."requested_at" >= $${params.push(query.from)}::date`
    if (query.to) where += ` AND o."requested_at" < ($${params.push(query.to)}::date + 1)`
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE
    const [{ count }] = await this.dataSource.query(`SELECT count(*)::int AS count FROM "maintenance_orders" o WHERE ${where}`, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT o.*, e."code" AS "equipment_code", e."name" AS "equipment_name" FROM "maintenance_orders" o JOIN "medical_equipment" e ON e."id" = o."equipment_id"
        WHERE ${where} ORDER BY o."requested_at" DESC, o."id" LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'maintenance_order',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { list: true, count: rows.length, includesCosts: true, mine: onlyMine }
    })
    return { items: rows.map(mapOrder), total: count, page, pageSize }
  }

  async findOne(id: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const order = await this.loadOrFail(this.dataSource, id, actor)
    const [parts, checklist, events, [equipment]] = await Promise.all([
      this.dataSource.query('SELECT * FROM "maintenance_order_parts" WHERE "order_id" = $1 AND "tenant_id" = $2 ORDER BY "created_at"', [
        id,
        actor.tenantId
      ]),
      this.dataSource.query('SELECT * FROM "maintenance_order_checklist" WHERE "order_id" = $1 AND "tenant_id" = $2 ORDER BY "position"', [
        id,
        actor.tenantId
      ]),
      this.dataSource.query('SELECT * FROM "maintenance_order_events" WHERE "order_id" = $1 AND "tenant_id" = $2 ORDER BY "changed_at"', [
        id,
        actor.tenantId
      ]),
      this.dataSource.query('SELECT "code","name","status" FROM "medical_equipment" WHERE "id" = $1', [order.equipment_id])
    ])
    await this.auditService.record({
      action: 'READ',
      resourceType: 'maintenance_order',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { includesCosts: true }
    })
    return {
      ...mapOrder(order),
      equipment: equipment ? camelize(equipment) : null,
      parts: (parts as Row[]).map(p => camelize(p, ['quantity', 'unitCost', 'lineCost'])),
      checklist: (checklist as Row[]).map(c => camelize(c)),
      events: (events as Row[]).map(e => camelize(e))
    }
  }

  /** Detalle de una solicitud propia (sin costos). */
  async findMine(id: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const order = await this.loadOrFail(this.dataSource, id, actor)
    if (order.requested_by !== actor.userId) throw new NotFoundException('Orden de mantenimiento no encontrada')
    return withoutCosts(mapOrder(order))
  }

  // ── Escrituras ───────────────────────────────────────────────────────────

  private async audited(
    actor: MaintenanceActor,
    id: string,
    action: 'UPDATE' | 'STATE_CHANGE',
    work: (manager: EntityManager) => Promise<{ before: Row; after: Row }>
  ): Promise<Record<string, unknown>> {
    try {
      const { after } = await this.auditService.audited(work, ({ before, after }) => ({
        action,
        resourceType: 'maintenance_order',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: {
          status: before.status,
          totalCost: before.total_cost,
          assignedUserId: before.assigned_user_id,
          supplierId: before.supplier_id
        },
        afterSummary: {
          code: after.code,
          status: after.status,
          totalCost: after.total_cost,
          downtimeMinutes: after.downtime_minutes,
          assignedUserId: after.assigned_user_id,
          supplierId: after.supplier_id
        }
      }))
      return mapOrder(after)
    } catch (error) {
      return rethrowDb(error)
    }
  }

  /** UPDATE condicionado al estado esperado; si no aplica, distingue inexistente (404) de estado distinto (409). */
  private async conditional(
    manager: EntityManager,
    id: string,
    actor: MaintenanceActor,
    allowed: string[],
    sets: string[],
    params: unknown[]
  ): Promise<{ before: Row; after: Row }> {
    const before = await this.loadOrFail(manager, id, actor)
    const base = params.length
    const rows: Row[] = rowsOf(
      await manager.query(
        `UPDATE "maintenance_orders" SET ${sets.join(', ')} WHERE "id" = $${base + 1} AND "tenant_id" = $${base + 2} AND "facility_id" = $${base + 3} AND "status" = ANY($${base + 4}) RETURNING *`,
        [...params, id, actor.tenantId, actor.facilityId, allowed]
      )
    )
    if (!rows.length) {
      const current = await this.loadOrFail(manager, id, actor)
      throw new ConflictException(`La orden ${String(current.code)} está ${STATUS_LABEL[String(current.status)]} y no admite esta operación`)
    }
    return { before, after: rows[0] }
  }

  async schedule(id: string, dto: ScheduleOrderRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    if (!dto.assignedUserId === !dto.supplierId) throw new BadRequestException('Indique el técnico interno o el proveedor externo (uno solo)')
    return this.audited(actor, id, 'STATE_CHANGE', async manager => {
      if (dto.assignedUserId) await this.assertAssignee(manager, actor, dto.assignedUserId)
      const sets = [`"status" = 'scheduled'`, `"status_changed_by" = $1`, `"scheduled_for" = $2`, `"assigned_user_id" = $3`, `"supplier_id" = $4`]
      const params: unknown[] = [actor.userId, dto.scheduledFor, dto.assignedUserId ?? null, dto.supplierId ?? null]
      if (dto.priority) sets.push(`"priority" = $${params.push(dto.priority)}`)
      return this.conditional(manager, id, actor, ['requested'], sets, params)
    })
  }

  async start(id: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    return this.audited(actor, id, 'STATE_CHANGE', manager =>
      this.conditional(manager, id, actor, ['scheduled'], [`"status" = 'in_progress'`, `"status_changed_by" = $1`], [actor.userId])
    )
  }

  async complete(id: string, dto: CompleteOrderRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const resolution = dto.resolution.trim()
    if (!resolution) throw new BadRequestException('Describa lo realizado')
    return this.audited(actor, id, 'STATE_CHANGE', manager =>
      this.conditional(
        manager,
        id,
        actor,
        ['in_progress'],
        [`"status" = 'completed'`, `"status_changed_by" = $1`, `"resolution" = $2`],
        [actor.userId, resolution]
      )
    )
  }

  async cancel(id: string, dto: CancelOrderRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El motivo es obligatorio')
    return this.audited(actor, id, 'STATE_CHANGE', manager =>
      this.conditional(
        manager,
        id,
        actor,
        ['requested', 'scheduled', 'in_progress'],
        [`"status" = 'cancelled'`, `"status_changed_by" = $1`, `"cancel_reason" = $2`],
        [actor.userId, reason]
      )
    )
  }

  /** Datos de la orden abierta: responsable, prioridad, costos propios y descripción de lo realizado. */
  async update(id: string, dto: UpdateOrderRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    if (dto.assignedUserId && dto.supplierId) throw new BadRequestException('Indique el técnico interno o el proveedor externo (uno solo)')
    return this.audited(actor, id, 'UPDATE', async manager => {
      const sets: string[] = []
      const params: unknown[] = []
      const add = (column: string, value: unknown): void => {
        sets.push(`"${column}" = $${params.push(value)}`)
      }
      if (dto.assignedUserId) {
        await this.assertAssignee(manager, actor, dto.assignedUserId)
        add('assigned_user_id', dto.assignedUserId)
        add('supplier_id', null)
      }
      if (dto.supplierId) {
        add('supplier_id', dto.supplierId)
        add('assigned_user_id', null)
      }
      if (dto.scheduledFor !== undefined) add('scheduled_for', dto.scheduledFor)
      if (dto.priority !== undefined) add('priority', dto.priority)
      if (dto.laborCost !== undefined) add('labor_cost', dto.laborCost)
      if (dto.externalCost !== undefined) add('external_cost', dto.externalCost)
      if (dto.resolution !== undefined) add('resolution', dto.resolution.trim() || null)
      if (!sets.length) throw new BadRequestException('No hay cambios para aplicar')
      sets.push(`"status_changed_by" = $${params.push(actor.userId)}`)
      return this.conditional(manager, id, actor, ['requested', 'scheduled', 'in_progress'], sets, params)
    })
  }

  /** Aprobación del costo alto: persona distinta de quien solicitó; el monto aprobado queda fijado (si el costo sube, hay que reaprobar). */
  async approveCost(id: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    return this.audited(actor, id, 'UPDATE', async manager => {
      const order = await this.loadOrFail(manager, id, actor, true)
      if (order.requested_by === actor.userId) throw new ConflictException('Quien solicita el mantenimiento no puede aprobar su costo')
      if (order.completed_by === actor.userId) throw new ConflictException('Quien completa la orden no puede aprobar su costo')
      return this.conditional(
        manager,
        id,
        actor,
        ['scheduled', 'in_progress'],
        [`"approved_by" = $1`, `"approved_total" = "total_cost"`, `"status_changed_by" = $1`],
        [actor.userId]
      )
    })
  }

  // ── Repuestos y checklist ────────────────────────────────────────────────

  async addPart(id: string, dto: AddPartRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    try {
      await this.auditService.audited(
        async manager => {
          await this.loadOrFail(manager, id, actor)
          const [part] = await manager.query(
            'INSERT INTO "maintenance_order_parts" ("tenant_id","order_id","part_code","description","quantity","unit_cost","created_by") VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
            [actor.tenantId, id, dto.partCode?.trim() || null, dto.description.trim(), dto.quantity, dto.unitCost, actor.userId]
          )
          return part as Row
        },
        part => ({
          action: 'UPDATE',
          resourceType: 'maintenance_order',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { partAdded: part.description, lineCost: part.line_cost }
        })
      )
    } catch (error) {
      return rethrowDb(error)
    }
    return this.findOne(id, actor)
  }

  async removePart(id: string, partId: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    try {
      await this.auditService.audited(
        async manager => {
          await this.loadOrFail(manager, id, actor)
          const rows: Row[] = rowsOf(
            await manager.query('DELETE FROM "maintenance_order_parts" WHERE "id" = $1 AND "order_id" = $2 AND "tenant_id" = $3 RETURNING *', [
              partId,
              id,
              actor.tenantId
            ])
          )
          if (!rows.length) throw new NotFoundException('Línea de repuesto no encontrada')
          return rows[0]
        },
        part => ({
          action: 'UPDATE',
          resourceType: 'maintenance_order',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { partRemoved: part.description, lineCost: part.line_cost }
        })
      )
    } catch (error) {
      return rethrowDb(error)
    }
    return this.findOne(id, actor)
  }

  async addChecklistItem(id: string, dto: AddChecklistItemRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const description = dto.description.trim()
    if (!description) throw new BadRequestException('La descripción es obligatoria')
    try {
      await this.auditService.audited(
        async manager => {
          await this.loadOrFail(manager, id, actor, true)
          const [{ next }] = await manager.query(
            'SELECT coalesce(max("position"), 0) + 1 AS next FROM "maintenance_order_checklist" WHERE "order_id" = $1',
            [id]
          )
          await this.insertChecklist(manager, actor.tenantId, id, [{ description, isRequired: dto.isRequired }], Number(next))
        },
        () => ({
          action: 'UPDATE',
          resourceType: 'maintenance_order',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { checklistItemAdded: description }
        })
      )
    } catch (error) {
      return rethrowDb(error)
    }
    return this.findOne(id, actor)
  }

  async updateChecklistItem(
    id: string,
    itemId: string,
    dto: UpdateChecklistItemRequestDto,
    actor: MaintenanceActor
  ): Promise<Record<string, unknown>> {
    try {
      await this.auditService.audited(
        async manager => {
          await this.loadOrFail(manager, id, actor)
          const rows: Row[] = rowsOf(
            await manager.query(
              `UPDATE "maintenance_order_checklist" SET "is_done" = $1, "done_by" = CASE WHEN $1 THEN $2::uuid END, "done_at" = CASE WHEN $1 THEN clock_timestamp() END, "notes" = coalesce($3, "notes")
              WHERE "id" = $4 AND "order_id" = $5 AND "tenant_id" = $6 RETURNING *`,
              [dto.isDone, actor.userId, dto.notes?.trim() || null, itemId, id, actor.tenantId]
            )
          )
          if (!rows.length) throw new NotFoundException('Actividad no encontrada')
          return rows[0]
        },
        item => ({
          action: 'UPDATE',
          resourceType: 'maintenance_order',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { checklistItem: item.description, isDone: item.is_done }
        })
      )
    } catch (error) {
      return rethrowDb(error)
    }
    return this.findOne(id, actor)
  }
}
