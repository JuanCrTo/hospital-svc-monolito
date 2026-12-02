import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { MAX_EXPORT_ROWS } from '../constants/purchasing.constants'
import { ListQueryDto } from '../dto/request/purchasing-request.dto'
import { PurchasingActor } from '../interfaces/purchasing.interface'
import { csvCell, Row } from '../utils/purchasing.util'
import { PurchaseOrderService } from './purchase-order.service'

const round2 = (n: number): number => Math.round(n * 100) / 100

/** Conciliación pedido vs recibido, indicadores y exportación. Todo lo que muestra precios o costos se audita. */
@Injectable()
export class PurchaseReportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly orders: PurchaseOrderService
  ) {}

  async reconciliation(orderId: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const orders: Row[] = await this.dataSource.query('SELECT * FROM "purchase_orders" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
      orderId,
      actor.tenantId,
      actor.facilityId
    ])
    if (!orders.length) throw new NotFoundException('Orden de compra no encontrada')
    const rows: Row[] = await this.dataSource.query(
      `SELECT l.*, m."name" AS "medication_name", COALESCE(r."value", 0) AS "received_value", r."avg_cost"
         FROM "purchase_order_lines" l LEFT JOIN "medications" m ON m."id" = l."medication_id"
         LEFT JOIN (SELECT "order_line_id", sum("quantity" * "unit_cost") AS "value", sum("quantity" * "unit_cost") / sum("quantity") AS "avg_cost"
                      FROM "purchase_receipt_lines" GROUP BY "order_line_id") r ON r."order_line_id" = l."id"
        WHERE l."order_id" = $1 ORDER BY l."line_no"`,
      [orderId]
    )
    const lines = rows.map(l => {
      const ordered = Number(l.quantity)
      const received = Number(l.received_quantity)
      const unitPrice = Number(l.unit_price)
      const avgCost = l.avg_cost === null ? null : Number(l.avg_cost)
      return {
        lineId: String(l.id),
        lineNo: Number(l.line_no),
        item: (l.medication_name as string) ?? (l.description as string),
        orderedQuantity: ordered,
        receivedQuantity: received,
        pendingQuantity: ordered - received,
        unitPrice,
        averageReceivedCost: avgCost === null ? null : Math.round(avgCost * 10000) / 10000,
        priceVariancePct: avgCost === null || unitPrice === 0 ? null : round2(((avgCost - unitPrice) / unitPrice) * 100),
        orderedValue: Number(l.line_subtotal),
        receivedValue: round2(Number(l.received_value)),
        complete: received === ordered
      }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: 'purchase_order_reconciliation',
      resourceId: orderId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { number: orders[0].number }
    })
    const orderedQty = lines.reduce((s, l) => s + l.orderedQuantity, 0)
    const receivedQty = lines.reduce((s, l) => s + l.receivedQuantity, 0)
    return {
      orderId,
      number: orders[0].number,
      status: orders[0].status,
      lines,
      totals: {
        orderedQuantity: orderedQty,
        receivedQuantity: receivedQty,
        pendingQuantity: orderedQty - receivedQty,
        fulfillmentPct: orderedQty ? round2((receivedQty / orderedQty) * 100) : null,
        orderedValue: round2(lines.reduce((s, l) => s + l.orderedValue, 0)),
        receivedValue: round2(lines.reduce((s, l) => s + l.receivedValue, 0))
      },
      reconciled: lines.every(l => l.complete)
    }
  }

  async indicators(query: { from?: string; to?: string }, actor: PurchasingActor): Promise<Record<string, unknown>> {
    if (query.from && query.to && query.to < query.from) throw new BadRequestException('El rango de fechas es inválido')
    const params = [actor.tenantId, actor.facilityId, query.from ?? null, query.to ?? null]
    const scope = `o."tenant_id" = $1 AND o."facility_id" = $2 AND o."status" IN ('approved','partially_received','received','closed')
      AND ($3::date IS NULL OR o."created_at" >= $3::date) AND ($4::date IS NULL OR o."created_at" < $4::date + 1)`
    const [fill]: Row[] = await this.dataSource.query(
      `SELECT count(DISTINCT o."id")::int AS "orders", COALESCE(sum(l."quantity"), 0)::bigint AS "ordered", COALESCE(sum(l."received_quantity"), 0)::bigint AS "received"
         FROM "purchase_orders" o JOIN "purchase_order_lines" l ON l."order_id" = o."id" WHERE ${scope}`,
      params
    )
    const [ontime]: Row[] = await this.dataSource.query(
      `SELECT count(*)::int AS "completed", count(*) FILTER (WHERE d."last_receipt"::date <= d."expected_date")::int AS "on_time"
         FROM (SELECT o."expected_date", (SELECT max(r."received_at") FROM "purchase_receipts" r WHERE r."order_id" = o."id") AS "last_receipt"
                 FROM "purchase_orders" o
                WHERE ${scope} AND o."expected_date" IS NOT NULL AND o."status" IN ('received','closed')
                  AND NOT EXISTS (SELECT 1 FROM "purchase_order_lines" l WHERE l."order_id" = o."id" AND l."received_quantity" < l."quantity")) d`,
      params
    )
    const spend: Row[] = await this.dataSource.query(
      `SELECT s."id" AS "supplier_id", s."code", s."name", count(DISTINCT o."id")::int AS "orders",
              (SELECT COALESCE(sum(o2."total"), 0) FROM "purchase_orders" o2 WHERE o2."supplier_id" = s."id" AND o2."tenant_id" = $1 AND o2."facility_id" = $2
                  AND o2."status" IN ('approved','partially_received','received','closed') AND ($3::date IS NULL OR o2."created_at" >= $3::date) AND ($4::date IS NULL OR o2."created_at" < $4::date + 1)) AS "ordered_total",
              (SELECT COALESCE(round(sum(rl."quantity" * rl."unit_cost"), 2), 0) FROM "purchase_receipt_lines" rl JOIN "purchase_receipts" r ON r."id" = rl."receipt_id"
                 JOIN "purchase_orders" o3 ON o3."id" = r."order_id" WHERE o3."supplier_id" = s."id" AND o3."tenant_id" = $1 AND o3."facility_id" = $2
                  AND ($3::date IS NULL OR o3."created_at" >= $3::date) AND ($4::date IS NULL OR o3."created_at" < $4::date + 1)) AS "received_value"
         FROM "purchase_orders" o JOIN "suppliers" s ON s."id" = o."supplier_id" WHERE ${scope}
        GROUP BY s."id", s."code", s."name" ORDER BY "ordered_total" DESC`,
      params
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'purchase_indicators',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { from: query.from ?? null, to: query.to ?? null, suppliers: spend.length }
    })
    const ordered = Number(fill.ordered)
    const received = Number(fill.received)
    const completed = Number(ontime.completed)
    return {
      from: query.from ?? null,
      to: query.to ?? null,
      fulfillment: {
        orders: Number(fill.orders),
        orderedQuantity: ordered,
        receivedQuantity: received,
        fulfillmentPct: ordered ? round2((received / ordered) * 100) : null,
        completedWithExpectedDate: completed,
        onTime: Number(ontime.on_time),
        onTimePct: completed ? round2((Number(ontime.on_time) / completed) * 100) : null
      },
      spendBySupplier: spend.map(s => ({
        supplierId: s.supplier_id,
        code: s.code,
        name: s.name,
        orders: Number(s.orders),
        orderedTotal: Number(s.ordered_total),
        receivedValue: Number(s.received_value)
      }))
    }
  }

  async exportCsv(query: ListQueryDto, actor: PurchasingActor): Promise<{ csv: string; rows: number }> {
    const orders = await this.orders.query(query, actor, MAX_EXPORT_ROWS)
    const received: Row[] = await this.dataSource.query(
      `SELECT r."order_id", round(sum(rl."quantity" * rl."unit_cost"), 2) AS "value" FROM "purchase_receipts" r JOIN "purchase_receipt_lines" rl ON rl."receipt_id" = r."id"
        WHERE r."tenant_id" = $1 AND r."facility_id" = $2 GROUP BY r."order_id"`,
      [actor.tenantId, actor.facilityId]
    )
    const valueByOrder = new Map(received.map(r => [String(r.order_id), r.value]))
    const header = [
      'number',
      'created_at',
      'supplier_code',
      'supplier_name',
      'status',
      'expected_date',
      'subtotal',
      'tax_total',
      'total',
      'received_value'
    ]
    const body = orders.map(o =>
      [
        o.number,
        o.created_at instanceof Date ? o.created_at.toISOString() : o.created_at,
        o.supplier_code,
        o.supplier_name,
        o.status,
        o.expected_date instanceof Date ? o.expected_date.toISOString().slice(0, 10) : o.expected_date,
        o.subtotal,
        o.tax_total,
        o.total,
        valueByOrder.get(String(o.id)) ?? '0.00'
      ]
        .map(csvCell)
        .join(',')
    )
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'purchase_order',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { rows: orders.length, status: query.status ?? null, from: query.from ?? null, to: query.to ?? null }
    })
    return { csv: [header.join(','), ...body].join('\n') + '\n', rows: orders.length }
  }
}
