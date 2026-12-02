import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { InventoryService } from 'src/pharmacy/inventory.service'
import { PURCHASE_SEQUENCES } from '../constants/purchasing.constants'
import { CreateReceiptDto } from '../dto/request/purchasing-request.dto'
import { PurchasingActor } from '../interfaces/purchasing.interface'
import { camelize, nextNumber, Row } from '../utils/purchasing.util'

const LINE_NUMERIC = ['unitCost']

/**
 * Recepción parcial o total. En UNA transacción: bloquea la orden, registra la recepción y, por cada medicamento, la entrada
 * del lote al inventario (servicio de farmacia, con costo unitario). La BD impide recibir más de lo pedido y los estados.
 * Idempotente por (orden, clave): repetir la clave con la misma carga devuelve la recepción original.
 */
@Injectable()
export class PurchaseReceiptService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly inventoryService: InventoryService
  ) {}

  async receive(orderId: string, dto: CreateReceiptDto, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          n: dto.deliveryNote ?? null,
          l: dto.lines.map(l => [l.orderLineId, l.quantity, l.lotNumber ?? null, l.expiresOn ?? null, l.unitCost])
        })
      )
      .digest('hex')
    const key = dto.idempotencyKey.trim()

    const result = await this.auditService.audited(
      async manager => {
        const orders: Row[] = await manager.query(
          'SELECT * FROM "purchase_orders" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 FOR UPDATE',
          [orderId, actor.tenantId, actor.facilityId]
        )
        const order = orders[0]
        if (!order) throw new NotFoundException('Orden de compra no encontrada')

        const prior: Row[] = await manager.query(
          'SELECT "id", "request_hash" FROM "purchase_receipts" WHERE "order_id" = $1 AND "idempotency_key" = $2',
          [orderId, key]
        )
        if (prior.length) {
          if (prior[0].request_hash !== hash) throw new ConflictException('La clave de idempotencia ya se usó con una recepción distinta')
          return { id: String(prior[0].id), replayed: true, number: '' }
        }
        if (!['approved', 'partially_received'].includes(String(order.status))) {
          throw new ConflictException(`Solo se recibe mercancía de órdenes aprobadas o parcialmente recibidas (estado: ${String(order.status)})`)
        }
        if (order.created_by === actor.userId)
          throw new ForbiddenException('Separación de funciones: quien creó la orden no puede recibir la mercancía')
        const approvers: Row[] = await manager.query('SELECT 1 FROM "purchase_order_approvals" WHERE "order_id" = $1 AND "approver_id" = $2', [
          orderId,
          actor.userId
        ])
        if (approvers.length) throw new ForbiddenException('Separación de funciones: quien aprobó la orden no puede recibir la mercancía')

        const olines: Row[] = await manager.query('SELECT * FROM "purchase_order_lines" WHERE "order_id" = $1', [orderId])
        const byId = new Map(olines.map(l => [String(l.id), l]))
        const requested = new Map<string, number>()
        for (const [index, line] of dto.lines.entries()) {
          const oline = byId.get(line.orderLineId)
          if (!oline) throw new BadRequestException(`Línea ${index + 1}: no pertenece a esta orden`)
          if (oline.medication_id) {
            if (!line.lotNumber?.trim() || !line.expiresOn)
              throw new BadRequestException(`Línea ${index + 1}: los medicamentos exigen lote y fecha de vencimiento`)
          } else if (line.lotNumber || line.expiresOn) {
            throw new BadRequestException(`Línea ${index + 1}: un ítem libre no lleva lote ni vencimiento`)
          }
          requested.set(line.orderLineId, (requested.get(line.orderLineId) ?? 0) + line.quantity)
        }
        for (const [lineId, qty] of requested) {
          const oline = byId.get(lineId)!
          const pending = Number(oline.quantity) - Number(oline.received_quantity)
          if (qty > pending) {
            throw new ConflictException(
              `No se puede recibir más de lo pedido: línea ${String(oline.line_no)} pide ${String(oline.quantity)}, ya recibido ${String(oline.received_quantity)}, pendiente ${pending}, se intenta recibir ${qty}`
            )
          }
        }

        const number = await nextNumber(manager, actor.tenantId, PURCHASE_SEQUENCES.receipt)
        const receipts: Row[] = await manager.query(
          `INSERT INTO "purchase_receipts" ("tenant_id", "facility_id", "order_id", "number", "idempotency_key", "request_hash", "delivery_note", "notes", "received_by")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING "id"`,
          [actor.tenantId, actor.facilityId, orderId, number, key, hash, dto.deliveryNote?.trim() || null, dto.notes?.trim() || null, actor.userId]
        )
        const receiptId = String(receipts[0].id)
        let inventoryEntries = 0
        for (const line of dto.lines) {
          const oline = byId.get(line.orderLineId)!
          let inventoryItemId: string | null = null
          let stockMovementId: string | null = null
          if (oline.medication_id) {
            const entry = await this.inventoryService.receiveLotInTransaction(
              manager,
              {
                medicationId: String(oline.medication_id),
                lotNumber: line.lotNumber!.trim(),
                expiresOn: line.expiresOn!,
                quantity: line.quantity,
                unitCost: line.unitCost,
                reason: `Recepción ${number} de la orden ${String(order.number)}`
              },
              actor.tenantId,
              actor.facilityId,
              actor.userId,
              receiptId
            )
            inventoryItemId = entry.inventoryItemId
            stockMovementId = entry.stockMovementId
            inventoryEntries++
          }
          await manager.query(
            `INSERT INTO "purchase_receipt_lines" ("tenant_id", "receipt_id", "order_line_id", "quantity", "lot_number", "expires_on", "unit_cost", "inventory_item_id", "stock_movement_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              actor.tenantId,
              receiptId,
              line.orderLineId,
              line.quantity,
              line.lotNumber?.trim() || null,
              line.expiresOn ?? null,
              line.unitCost,
              inventoryItemId,
              stockMovementId
            ]
          )
        }
        return { id: receiptId, replayed: false, number, inventoryEntries, orderNumber: String(order.number) }
      },
      r =>
        r.replayed
          ? null
          : {
              action: 'CREATE',
              resourceType: 'purchase_receipt',
              resourceId: r.id,
              actorUserId: actor.userId,
              tenantId: actor.tenantId,
              facilityId: actor.facilityId,
              afterSummary: { number: r.number, orderId, order: r.orderNumber, lines: dto.lines.length, inventoryEntries: r.inventoryEntries }
            }
    )
    const receipt = await this.loadReceipt(result.id, actor)
    const order: Row[] = await this.dataSource.query('SELECT "status" FROM "purchase_orders" WHERE "id" = $1', [orderId])
    return { replayed: result.replayed, orderStatus: order[0]?.status, ...receipt }
  }

  private async loadReceipt(id: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "purchase_receipts" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    const lines: Row[] = await this.dataSource.query(
      `SELECT rl.*, ol."line_no", ol."description", m."name" AS "medication_name" FROM "purchase_receipt_lines" rl
         JOIN "purchase_order_lines" ol ON ol."id" = rl."order_line_id" LEFT JOIN "medications" m ON m."id" = ol."medication_id"
        WHERE rl."receipt_id" = $1 ORDER BY ol."line_no", rl."id"`,
      [id]
    )
    const { requestHash: _hash, ...receipt } = camelize<Record<string, unknown>>(rows[0])
    return { ...receipt, lines: lines.map(l => camelize(l, LINE_NUMERIC)) }
  }

  async list(orderId: string, actor: PurchasingActor): Promise<Array<Record<string, unknown>>> {
    const orders: Row[] = await this.dataSource.query(
      'SELECT "number" FROM "purchase_orders" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
      [orderId, actor.tenantId, actor.facilityId]
    )
    if (!orders.length) throw new NotFoundException('Orden de compra no encontrada')
    const ids: Row[] = await this.dataSource.query('SELECT "id" FROM "purchase_receipts" WHERE "order_id" = $1 ORDER BY "received_at"', [orderId])
    const out = []
    for (const row of ids) out.push(await this.loadReceipt(String(row.id), actor))
    await this.auditService.record({
      action: 'READ',
      resourceType: 'purchase_receipt',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { orderId, count: out.length }
    })
    return out
  }
}
