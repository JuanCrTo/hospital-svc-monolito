import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { assertDifferentActor } from 'src/common/utils/separation-of-duties.util'
import { DEFAULT_ADJUSTMENT_APPROVAL_THRESHOLD } from './constants/inventory.constants'
import { CreateLotRequestDto } from './dto/request/create-lot-request.dto'
import { CreateStockMovementRequestDto } from './dto/request/create-stock-movement-request.dto'
import { DecideAdjustmentRequestDto } from './dto/request/decide-adjustment-request.dto'
import { mapInventory } from './mapper/pharmacy-response.mapper'
import { InventoryItem } from './model/inventory-item.entity'
import { Medication } from './model/medication.entity'
import { StockAdjustmentRequest } from './model/stock-adjustment-request.entity'
import { StockMovement } from './model/stock-movement.entity'

interface MovementInput {
  item: InventoryItem
  unitCost?: number | null
  movementType: StockMovement['movementType']
  quantity: number
  reason: string
  reasonCode?: string | null
  referenceId?: string | null
  actorUserId: string
}

/**
 * Inventario como libro mayor: el saldo de cada lote lo calcula la BD al insertar cada movimiento
 * (trigger stock_movement_apply). Este servicio NUNCA escribe el saldo; solo registra movimientos validados.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService
  ) {}

  /** Entrada de mercancía: crea el lote (o suma al existente con el mismo vencimiento) y registra la entrada. */
  async createLot(dto: CreateLotRequestDto, tenantId: string, facilityId: string, actorUserId: string) {
    this.requireFacility(facilityId)
    return this.dataSource.transaction(async manager => {
      const { inventoryItemId } = await this.receiveLotInTransaction(manager, dto, tenantId, facilityId, actorUserId)
      return mapInventory(await manager.getRepository(InventoryItem).findOneOrFail({ where: { id: inventoryItemId } }))
    })
  }

  /**
   * Entrada de lote dentro de una transacción ya abierta (la usan Compras y la API de lotes): mismas validaciones,
   * costo unitario obligatorio y movimiento enlazado a `referenceId` si se indica. Devuelve el lote y el movimiento.
   */
  async receiveLotInTransaction(
    manager: EntityManager,
    dto: CreateLotRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string,
    referenceId?: string | null
  ): Promise<{ inventoryItemId: string; stockMovementId: string }> {
    const medication = await manager.getRepository(Medication).findOne({ where: { id: dto.medicationId, tenantId } })
    if (!medication) throw new NotFoundException('Medication not found')
    if (medication.status !== 'active') throw new ConflictException('Cannot receive stock of an inactive medication')
    const expiresOn = dto.expiresOn.slice(0, 10)
    if (expiresOn <= (await this.today(manager, facilityId))) throw new BadRequestException('Expired or same-day-expiring lots cannot be received')

    const lotNumber = dto.lotNumber.trim()
    const items = manager.getRepository(InventoryItem)
    let item = await items.findOne({ where: { tenantId, facilityId, medicationId: medication.id, lotNumber }, lock: { mode: 'pessimistic_write' } })
    if (item && String(item.expiresOn).slice(0, 10) !== expiresOn) {
      throw new ConflictException(`Lot ${lotNumber} already exists with expiry ${String(item.expiresOn).slice(0, 10)}`)
    }
    if (!item)
      item = await items.save(
        items.create({ tenantId, facilityId, medicationId: medication.id, lotNumber, expiresOn, quantityOnHand: 0, unitCost: null })
      )
    const movement = await this.insertMovement(manager, {
      item,
      movementType: 'receipt',
      quantity: dto.quantity,
      unitCost: dto.unitCost,
      reason: dto.reason?.trim() || 'Entrada de mercancía',
      referenceId: referenceId ?? null,
      actorUserId
    })
    return { inventoryItemId: item.id, stockMovementId: movement.id }
  }

  /**
   * Movimiento manual sobre un lote existente:
   * - receipt: cantidad > 0, lote no vencido;
   * - adjustment: motivo de catálogo obligatorio; las bajas grandes quedan como solicitud para aprobación de otra persona.
   */
  async recordMovement(dto: CreateStockMovementRequestDto, tenantId: string, facilityId: string, actorUserId: string) {
    this.requireFacility(facilityId)
    if (dto.movementType === 'receipt' && dto.quantity <= 0) throw new BadRequestException('A receipt must have a positive quantity')
    if (dto.movementType === 'adjustment' && !dto.reasonCode) throw new BadRequestException('reasonCode is required for adjustments')

    return this.dataSource.transaction(async manager => {
      const item = await manager
        .getRepository(InventoryItem)
        .findOne({ where: { id: dto.inventoryItemId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
      if (!item) throw new NotFoundException('Inventory lot not found in this facility (create it with POST /pharmacy/inventory/lots)')
      if (dto.movementType === 'receipt' && String(item.expiresOn).slice(0, 10) <= (await this.today(manager, facilityId))) {
        throw new BadRequestException('Cannot receive stock into an expired lot')
      }

      if (dto.movementType === 'adjustment' && dto.quantity < 0 && -dto.quantity > this.approvalThreshold()) {
        const request = await manager.getRepository(StockAdjustmentRequest).save(
          manager.getRepository(StockAdjustmentRequest).create({
            tenantId,
            facilityId,
            inventoryItemId: item.id,
            quantity: dto.quantity,
            reasonCode: dto.reasonCode!,
            reason: dto.reason.trim(),
            status: 'pending',
            requestedBy: actorUserId
          })
        )
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'stock_adjustment_request',
            resourceId: request.id,
            tenantId,
            facilityId,
            afterSummary: { inventoryItemId: item.id, quantity: dto.quantity, reasonCode: dto.reasonCode, status: 'pending' }
          },
          manager
        )
        return { applied: false, pendingApproval: true, request: this.mapRequest(request) }
      }

      await this.insertMovement(manager, {
        item,
        movementType: dto.movementType,
        quantity: dto.quantity,
        reason: dto.reason.trim(),
        reasonCode: dto.reasonCode ?? null,
        unitCost: dto.movementType === 'receipt' ? (dto.unitCost ?? null) : null,
        actorUserId
      })
      const updated = await manager.getRepository(InventoryItem).findOneOrFail({ where: { id: item.id } })
      return { applied: true, pendingApproval: false, item: mapInventory(updated) }
    })
  }

  async listAdjustmentRequests(tenantId: string, facilityId: string, status?: string) {
    this.requireFacility(facilityId)
    const where: Record<string, unknown> = { tenantId, facilityId }
    if (status) where.status = status
    const rows = await this.dataSource.getRepository(StockAdjustmentRequest).find({ where, order: { requestedAt: 'DESC' }, take: 200 })
    return rows.map(row => this.mapRequest(row))
  }

  /** Aprueba (aplica la baja) o rechaza una solicitud. Quien la solicitó no puede decidirla. */
  async decideAdjustment(id: string, dto: DecideAdjustmentRequestDto, tenantId: string, facilityId: string, actorUserId: string) {
    this.requireFacility(facilityId)
    return this.dataSource.transaction(async manager => {
      const requests = manager.getRepository(StockAdjustmentRequest)
      const request = await requests.findOne({ where: { id, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
      if (!request) throw new NotFoundException('Adjustment request not found')
      if (request.status !== 'pending') throw new ConflictException(`Adjustment request is already ${request.status}`)
      assertDifferentActor(request.requestedBy, actorUserId, 'the person who requested the adjustment cannot approve it')

      let movementId: string | null = null
      if (dto.approve) {
        const item = await manager.getRepository(InventoryItem).findOneOrFail({ where: { id: request.inventoryItemId, tenantId } })
        const movement = await this.insertMovement(manager, {
          item,
          movementType: 'adjustment',
          quantity: request.quantity,
          reason: request.reason,
          reasonCode: request.reasonCode,
          referenceId: request.id,
          actorUserId
        })
        movementId = movement.id
      }
      const decidedAt = new Date()
      await requests.update(
        { id: request.id, status: 'pending' },
        { status: dto.approve ? 'approved' : 'rejected', decidedBy: actorUserId, decidedAt, decisionNote: dto.note?.trim() || null, movementId }
      )
      await this.auditService.record(
        {
          action: 'STATE_CHANGE',
          resourceType: 'stock_adjustment_request',
          resourceId: request.id,
          tenantId,
          facilityId,
          beforeSummary: { status: 'pending' },
          afterSummary: { status: dto.approve ? 'approved' : 'rejected', movementId, requestedBy: request.requestedBy }
        },
        manager
      )
      return this.mapRequest(await requests.findOneOrFail({ where: { id: request.id } }))
    })
  }

  /** Conciliación: lotes cuyo saldo no coincide con la suma de sus movimientos (debe estar SIEMPRE vacía). */
  async reconciliation(tenantId: string, facilityId: string) {
    this.requireFacility(facilityId)
    const rows: Array<{ inventory_item_id: string; quantity_on_hand: number; ledger_total: string }> = await this.dataSource.query(
      `SELECT m.* FROM inventory_ledger_mismatches() m JOIN "inventory_items" i ON i."id" = m."inventory_item_id"
       WHERE i."tenant_id" = $1 AND i."facility_id" = $2`,
      [tenantId, facilityId]
    )
    return {
      consistent: rows.length === 0,
      mismatches: rows.map(row => ({
        inventoryItemId: row.inventory_item_id,
        quantityOnHand: row.quantity_on_hand,
        ledgerTotal: Number(row.ledger_total)
      }))
    }
  }

  /** Valorización del inventario de la sede: existencias × costo promedio por lote (los vencidos aparte). */
  async valuation(tenantId: string, facilityId: string) {
    this.requireFacility(facilityId)
    const rows: Array<Record<string, string>> = await this.dataSource.query(
      `SELECT m."id" AS "medication_id", m."code", m."name",
              SUM(i."quantity_on_hand")::int AS "quantity",
              ROUND(SUM(i."quantity_on_hand" * COALESCE(i."unit_cost", 0)), 2) AS "value",
              SUM(i."quantity_on_hand") FILTER (WHERE i."unit_cost" IS NULL)::int AS "uncosted_quantity",
              COALESCE(SUM(i."quantity_on_hand") FILTER (WHERE i."expires_on" < (now() AT TIME ZONE f."timezone")::date), 0)::int AS "expired_quantity"
       FROM "inventory_items" i
       JOIN "medications" m ON m."id" = i."medication_id"
       JOIN "facilities" f ON f."id" = i."facility_id"
       WHERE i."tenant_id" = $1 AND i."facility_id" = $2 AND i."quantity_on_hand" > 0
       GROUP BY m."id", m."code", m."name"
       ORDER BY m."name"`,
      [tenantId, facilityId]
    )
    const items = rows.map(row => ({
      medicationId: row.medication_id,
      code: row.code,
      name: row.name,
      quantity: Number(row.quantity),
      value: Number(row.value),
      uncostedQuantity: Number(row.uncosted_quantity ?? 0),
      expiredQuantity: Number(row.expired_quantity)
    }))
    return { totalValue: Math.round(items.reduce((sum, item) => sum + item.value, 0) * 100) / 100, items }
  }

  /** Kardex de un lote: cada movimiento con su costo y el saldo resultante. */
  async kardex(inventoryItemId: string, tenantId: string, facilityId: string) {
    this.requireFacility(facilityId)
    const item = await this.dataSource.getRepository(InventoryItem).findOne({ where: { id: inventoryItemId, tenantId, facilityId } })
    if (!item) throw new NotFoundException('Inventory lot not found')
    const movements = await this.dataSource
      .getRepository(StockMovement)
      .find({ where: { inventoryItemId, tenantId }, order: { createdAt: 'ASC', id: 'ASC' } })
    return {
      lot: mapInventory(item),
      movements: movements.map(m => ({
        id: m.id,
        type: m.movementType,
        quantity: m.quantity,
        unitCost: m.unitCost,
        value: m.unitCost === null ? null : Math.round(m.quantity * m.unitCost * 100) / 100,
        balanceAfter: m.balanceAfter,
        reasonCode: m.reasonCode,
        reason: m.reason,
        referenceId: m.referenceId,
        performedBy: m.performedBy,
        createdAt: m.createdAt
      }))
    }
  }

  /** Registra un movimiento; la BD bloquea el lote, valida el saldo y lo actualiza (balance_after lo fija el trigger). */
  async insertMovement(manager: EntityManager, input: MovementInput): Promise<StockMovement> {
    const movements = manager.getRepository(StockMovement)
    const movement = await movements.save(
      movements.create({
        tenantId: input.item.tenantId,
        facilityId: input.item.facilityId,
        inventoryItemId: input.item.id,
        movementType: input.movementType,
        quantity: input.quantity,
        balanceAfter: 0,
        performedBy: input.actorUserId,
        reason: input.reason,
        reasonCode: input.reasonCode ?? null,
        referenceId: input.referenceId ?? null,
        unitCost: input.unitCost ?? null
      })
    )
    await this.auditService.record(
      {
        action: 'CREATE',
        resourceType: 'stock_movement',
        resourceId: movement.id,
        tenantId: input.item.tenantId,
        facilityId: input.item.facilityId,
        afterSummary: { inventoryItemId: input.item.id, type: input.movementType, quantity: input.quantity, reasonCode: input.reasonCode ?? null }
      },
      manager
    )
    return movement
  }

  private async today(manager: EntityManager, facilityId: string): Promise<string> {
    const [row]: Array<{ today: string }> = await manager.query(
      `SELECT to_char((now() AT TIME ZONE "timezone")::date, 'YYYY-MM-DD') AS "today" FROM "facilities" WHERE "id" = $1`,
      [facilityId]
    )
    return row?.today ?? new Date().toISOString().slice(0, 10)
  }

  private approvalThreshold(): number {
    const value = Number(this.configService.get<string>('INVENTORY_ADJUSTMENT_APPROVAL_THRESHOLD'))
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_ADJUSTMENT_APPROVAL_THRESHOLD
  }

  private requireFacility(facilityId: string | null): void {
    if (!facilityId) throw new ForbiddenException('An active facility context is required')
  }

  private mapRequest(request: StockAdjustmentRequest) {
    return {
      id: request.id,
      inventoryItemId: request.inventoryItemId,
      quantity: request.quantity,
      reasonCode: request.reasonCode,
      reason: request.reason,
      status: request.status,
      requestedBy: request.requestedBy,
      requestedAt: request.requestedAt,
      decidedBy: request.decidedBy,
      decidedAt: request.decidedAt,
      decisionNote: request.decisionNote,
      movementId: request.movementId
    }
  }
}
