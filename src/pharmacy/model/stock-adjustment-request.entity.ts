import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

/** Solicitud de baja de inventario que supera el umbral: la aprueba otra persona (inventory:approve). */
@Entity('stock_adjustment_requests')
export class StockAdjustmentRequest {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @Column({ name: 'facility_id', type: 'uuid' }) facilityId: string
  @Column({ name: 'inventory_item_id', type: 'uuid' }) inventoryItemId: string
  @Column({ type: 'integer' }) quantity: number
  @Column({ name: 'reason_code', type: 'varchar', length: 30 }) reasonCode: string
  @Column({ type: 'varchar', length: 500 }) reason: string
  @Column({ type: 'varchar', length: 20, default: 'pending' }) status: 'pending' | 'approved' | 'rejected'
  @Column({ name: 'requested_by', type: 'uuid' }) requestedBy: string
  @Column({ name: 'requested_at', type: 'timestamptz', default: () => 'now()' }) requestedAt: Date
  @Column({ name: 'decided_by', type: 'uuid', nullable: true }) decidedBy: string | null
  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true }) decidedAt: Date | null
  @Column({ name: 'decision_note', type: 'varchar', length: 500, nullable: true }) decisionNote: string | null
  @Column({ name: 'movement_id', type: 'uuid', nullable: true }) movementId: string | null
}
