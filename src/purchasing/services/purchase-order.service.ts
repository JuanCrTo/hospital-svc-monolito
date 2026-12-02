import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PURCHASE_SEQUENCES } from '../constants/purchasing.constants'
import { CreatePurchaseOrderDto, ListQueryDto } from '../dto/request/purchasing-request.dto'
import { PurchasingActor } from '../interfaces/purchasing.interface'
import { camelize, nextNumber, Row, returned } from '../utils/purchasing.util'
import { PurchaseSettingsService } from './purchase-settings.service'

export const ORDER_NUMERIC = ['subtotal', 'taxTotal', 'total', 'secondApprovalThreshold']
export const LINE_NUMERIC = ['unitPrice', 'taxRate', 'lineSubtotal', 'taxAmount', 'lineTotal']

/**
 * Órdenes de compra. Todas las transiciones bloquean la orden (`FOR UPDATE`) y cambian el estado con UPDATE condicional;
 * la BD valida además estados, totales, tope y separación de funciones.
 */
@Injectable()
export class PurchaseOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly settings: PurchaseSettingsService
  ) {}

  async create(dto: CreatePurchaseOrderDto, actor: PurchasingActor): Promise<Record<string, unknown>> {
    if (dto.expectedDate && dto.expectedDate < new Date().toISOString().slice(0, 10))
      throw new BadRequestException('La fecha esperada no puede estar en el pasado')
    const created = await this.auditService.audited(
      async manager => {
        const threshold = await this.settings.requireThreshold(manager, actor.tenantId)
        const suppliers: Row[] = await manager.query('SELECT "status" FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2', [
          dto.supplierId,
          actor.tenantId
        ])
        if (!suppliers.length) throw new NotFoundException('Proveedor no encontrado')
        if (suppliers[0].status !== 'active')
          throw new ConflictException(`Solo un proveedor activo puede recibir órdenes de compra (estado: ${String(suppliers[0].status)})`)

        let requestLines = new Map<string, Row>()
        if (dto.requestId) {
          const marked: Row[] = returned(
            await manager.query(
              `UPDATE "purchase_requests" SET "status" = 'ordered', "updated_at" = now()
              WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "status" = 'pending' RETURNING "id"`,
              [dto.requestId, actor.tenantId, actor.facilityId]
            )
          )
          if (!marked.length) {
            const exists: Row[] = await manager.query(
              'SELECT "status" FROM "purchase_requests" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
              [dto.requestId, actor.tenantId, actor.facilityId]
            )
            if (!exists.length) throw new NotFoundException('Solicitud de compra no encontrada')
            throw new ConflictException(`La solicitud ya no está pendiente (estado: ${String(exists[0].status)})`)
          }
          const lines: Row[] = await manager.query('SELECT * FROM "purchase_request_lines" WHERE "request_id" = $1', [dto.requestId])
          requestLines = new Map(lines.map(l => [String(l.id), l]))
        } else if (dto.lines.some(l => l.requestLineId)) {
          throw new BadRequestException('requestLineId requiere indicar requestId')
        }

        const taxCache = new Map<string, Row>()
        const resolved = []
        for (const [index, line] of dto.lines.entries()) {
          const n = index + 1
          let medicationId = line.medicationId ?? null
          let description = line.description?.trim() || null
          let unit = line.unit?.trim() || null
          let quantity = line.quantity
          if (line.requestLineId) {
            const rl = requestLines.get(line.requestLineId)
            if (!rl) throw new BadRequestException(`Línea ${n}: la línea de solicitud no pertenece a la solicitud indicada`)
            if (medicationId || description) throw new BadRequestException(`Línea ${n}: con requestLineId el ítem se toma de la solicitud`)
            medicationId = (rl.medication_id as string) ?? null
            description = (rl.description as string) ?? null
            unit = unit ?? (rl.unit as string) ?? null
            quantity = quantity ?? Number(rl.quantity)
          }
          if (!!medicationId === !!description)
            throw new BadRequestException(`Línea ${n}: indique el medicamento del catálogo o la descripción del ítem libre (uno solo)`)
          if (!quantity) throw new BadRequestException(`Línea ${n}: la cantidad es obligatoria`)
          let taxRate = '0'
          if (line.taxRateId) {
            if (!taxCache.has(line.taxRateId)) {
              const rows: Row[] = await manager.query('SELECT "rate", "active" FROM "purchase_tax_rates" WHERE "id" = $1 AND "tenant_id" = $2', [
                line.taxRateId,
                actor.tenantId
              ])
              if (!rows.length) throw new NotFoundException('Impuesto no encontrado')
              taxCache.set(line.taxRateId, rows[0])
            }
            const tax = taxCache.get(line.taxRateId)!
            if (!tax.active) throw new ConflictException('El impuesto está inactivo')
            taxRate = String(tax.rate)
          }
          resolved.push({ line, medicationId, description, unit, quantity, taxRate, n })
        }
        for (const id of new Set(resolved.map(r => r.medicationId).filter(Boolean))) {
          const meds: Row[] = await manager.query('SELECT "status" FROM "medications" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
          if (!meds.length) throw new NotFoundException('Medicamento no encontrado')
          if (meds[0].status !== 'active') throw new ConflictException('El medicamento está inactivo')
        }

        const number = await nextNumber(manager, actor.tenantId, PURCHASE_SEQUENCES.order)
        const rows: Row[] = await manager.query(
          `INSERT INTO "purchase_orders" ("tenant_id", "facility_id", "number", "supplier_id", "request_id", "expected_date", "notes", "second_approval_threshold", "created_by", "status_changed_by")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING "id"`,
          [
            actor.tenantId,
            actor.facilityId,
            number,
            dto.supplierId,
            dto.requestId ?? null,
            dto.expectedDate ?? null,
            dto.notes?.trim() || null,
            threshold,
            actor.userId
          ]
        )
        const id = String(rows[0].id)
        for (const r of resolved) {
          await manager.query(
            `INSERT INTO "purchase_order_lines" ("tenant_id", "order_id", "line_no", "request_line_id", "medication_id", "description", "unit", "quantity", "unit_price", "tax_rate_id", "tax_rate")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              actor.tenantId,
              id,
              r.n,
              r.line.requestLineId ?? null,
              r.medicationId,
              r.description,
              r.unit,
              r.quantity,
              r.line.unitPrice,
              r.line.taxRateId ?? null,
              r.taxRate
            ]
          )
        }
        const totals: Row[] = await manager.query('SELECT "total" FROM "purchase_orders" WHERE "id" = $1', [id])
        return { id, number, total: Number(totals[0].total) }
      },
      ({ id, number, total }) => ({
        action: 'CREATE',
        resourceType: 'purchase_order',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { number, supplierId: dto.supplierId, requestId: dto.requestId ?? null, lines: dto.lines.length, total }
      })
    )
    return this.load(created.id, actor, false)
  }

  async list(query: ListQueryDto, actor: PurchasingActor): Promise<Array<Record<string, unknown>>> {
    const rows = await this.query(query, actor, 200)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'purchase_order',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { count: rows.length }
    })
    return rows.map(row => camelize(row, ORDER_NUMERIC))
  }

  /** Consulta compartida con la exportación CSV. */
  async query(query: ListQueryDto, actor: PurchasingActor, limit: number): Promise<Row[]> {
    return this.dataSource.query(
      `SELECT o.*, s."code" AS "supplier_code", s."name" AS "supplier_name"
         FROM "purchase_orders" o JOIN "suppliers" s ON s."id" = o."supplier_id"
        WHERE o."tenant_id" = $1 AND o."facility_id" = $2
          AND ($3::text IS NULL OR o."status" = $3) AND ($4::uuid IS NULL OR o."supplier_id" = $4)
          AND ($5::date IS NULL OR o."created_at" >= $5::date) AND ($6::date IS NULL OR o."created_at" < $6::date + 1)
        ORDER BY o."created_at" DESC LIMIT ${limit}`,
      [actor.tenantId, actor.facilityId, query.status ?? null, query.supplierId ?? null, query.from ?? null, query.to ?? null]
    )
  }

  async findOne(id: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    return this.load(id, actor, true)
  }

  private async load(id: string, actor: PurchasingActor, audit: boolean): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT o.*, s."code" AS "supplier_code", s."name" AS "supplier_name" FROM "purchase_orders" o JOIN "suppliers" s ON s."id" = o."supplier_id"
        WHERE o."id" = $1 AND o."tenant_id" = $2 AND o."facility_id" = $3`,
      [id, actor.tenantId, actor.facilityId]
    )
    if (!rows.length) throw new NotFoundException('Orden de compra no encontrada')
    const lines: Row[] = await this.dataSource.query(
      `SELECT l.*, m."name" AS "medication_name", m."code" AS "medication_code" FROM "purchase_order_lines" l
         LEFT JOIN "medications" m ON m."id" = l."medication_id" WHERE l."order_id" = $1 ORDER BY l."line_no"`,
      [id]
    )
    const approvals: Row[] = await this.dataSource.query('SELECT * FROM "purchase_order_approvals" WHERE "order_id" = $1 ORDER BY "decided_at"', [id])
    const history: Row[] = await this.dataSource.query('SELECT * FROM "purchase_order_history" WHERE "order_id" = $1 ORDER BY "changed_at"', [id])
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'purchase_order',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { number: rows[0].number, status: rows[0].status }
      })
    }
    const order = camelize<Record<string, unknown>>(rows[0], ORDER_NUMERIC)
    return {
      ...order,
      requiredApprovals: Number(rows[0].total) > Number(rows[0].second_approval_threshold) ? 2 : 1,
      lines: lines.map(l => camelize(l, LINE_NUMERIC)),
      approvals: approvals.map(a => camelize(a)),
      history: history.map(h => camelize(h))
    }
  }

  private async lock(manager: EntityManager, id: string, actor: PurchasingActor): Promise<Row> {
    const rows: Row[] = await manager.query(
      'SELECT * FROM "purchase_orders" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 FOR UPDATE',
      [id, actor.tenantId, actor.facilityId]
    )
    if (!rows.length) throw new NotFoundException('Orden de compra no encontrada')
    return rows[0]
  }

  private assertDifferentFromCreator(order: Row, actor: PurchasingActor, what: string): void {
    if (order.created_by === actor.userId) throw new ForbiddenException(`Separación de funciones: quien creó la orden no puede ${what}`)
  }

  /** Aprueba; sobre el tope exige un segundo aprobador distinto. La orden pasa a aprobada al reunir las aprobaciones requeridas. */
  async approve(id: string, note: string | undefined, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const order = await this.lock(manager, id, actor)
        if (order.status !== 'pending_approval')
          throw new ConflictException(`La orden no está pendiente de aprobación (estado: ${String(order.status)})`)
        this.assertDifferentFromCreator(order, actor, 'aprobarla')
        const prior: Row[] = await manager.query('SELECT 1 FROM "purchase_order_approvals" WHERE "order_id" = $1 AND "approver_id" = $2', [
          id,
          actor.userId
        ])
        if (prior.length) throw new ConflictException('Usted ya registró su decisión sobre esta orden; el segundo aprobador debe ser otra persona')
        await manager.query(
          'INSERT INTO "purchase_order_approvals" ("tenant_id", "order_id", "approver_id", "decision", "note") VALUES ($1, $2, $3, \'approve\', $4)',
          [actor.tenantId, id, actor.userId, note?.trim() || null]
        )
        const required = Number(order.total) > Number(order.second_approval_threshold) ? 2 : 1
        const counted: Row[] = await manager.query(
          'SELECT count(*)::int AS n FROM "purchase_order_approvals" WHERE "order_id" = $1 AND "decision" = \'approve\'',
          [id]
        )
        const approvals = Number(counted[0].n)
        let approved = false
        if (approvals >= required) {
          const updated: Row[] = returned(
            await manager.query(
              `UPDATE "purchase_orders" SET "status" = 'approved', "status_reason" = 'Aprobada', "status_changed_by" = $2 WHERE "id" = $1 AND "status" = 'pending_approval' RETURNING "id"`,
              [id, actor.userId]
            )
          )
          approved = updated.length === 1
        }
        return { number: String(order.number), required, approvals, approved }
      },
      r => ({
        action: 'STATE_CHANGE',
        resourceType: 'purchase_order',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: 'pending_approval' },
        afterSummary: {
          number: r.number,
          status: r.approved ? 'approved' : 'pending_approval',
          approvals: r.approvals,
          requiredApprovals: r.required
        }
      })
    )
    return this.load(id, actor, false)
  }

  async reject(id: string, reason: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.transition(id, actor, ['pending_approval'], 'cancelled', `Rechazada: ${reason.trim()}`, async (manager, order) => {
      this.assertDifferentFromCreator(order, actor, 'rechazarla')
      await manager.query(
        'INSERT INTO "purchase_order_approvals" ("tenant_id", "order_id", "approver_id", "decision", "note") VALUES ($1, $2, $3, \'reject\', $4)',
        [actor.tenantId, id, actor.userId, reason.trim()]
      )
    })
    return this.load(id, actor, false)
  }

  async cancel(id: string, reason: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.transition(id, actor, ['pending_approval', 'approved'], 'cancelled', reason.trim())
    return this.load(id, actor, false)
  }

  async close(id: string, reason: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.transition(id, actor, ['partially_received', 'received'], 'closed', reason.trim())
    return this.load(id, actor, false)
  }

  private async transition(
    id: string,
    actor: PurchasingActor,
    from: string[],
    to: string,
    reason: string,
    before?: (manager: EntityManager, order: Row) => Promise<void>
  ): Promise<void> {
    await this.auditService.audited(
      async manager => {
        const order = await this.lock(manager, id, actor)
        if (!from.includes(String(order.status)))
          throw new ConflictException(`No se puede pasar de ${String(order.status)} a ${to}; estados válidos de origen: ${from.join(', ')}`)
        if (before) await before(manager, order)
        const updated: Row[] = returned(
          await manager.query(
            `UPDATE "purchase_orders" SET "status" = $2, "status_reason" = $3, "status_changed_by" = $4 WHERE "id" = $1 AND "status" = ANY($5) RETURNING "id"`,
            [id, to, reason, actor.userId, from]
          )
        )
        if (!updated.length) throw new ConflictException('La orden cambió de estado; recargue e intente de nuevo')
        return { number: String(order.number), from: String(order.status) }
      },
      r => ({
        action: 'STATE_CHANGE',
        resourceType: 'purchase_order',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: r.from },
        afterSummary: { number: r.number, status: to, reason }
      })
    )
  }
}
