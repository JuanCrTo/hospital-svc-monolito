import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/** Historial inmutable de creación, estados, ubicación y traslados (lo escribe el trigger de la BD). */
@Entity('equipment_history')
@Index('idx_equipment_history_equipment', ['equipmentId', 'changedAt'])
export class EquipmentHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'equipment_id', type: 'uuid' })
  equipmentId: string

  @Column({ name: 'event_type', type: 'varchar', length: 20 })
  eventType: 'created' | 'status' | 'location' | 'transfer'

  @Column({ name: 'from_status', type: 'varchar', length: 20, nullable: true })
  fromStatus: string | null

  @Column({ name: 'to_status', type: 'varchar', length: 20, nullable: true })
  toStatus: string | null

  @Column({ name: 'from_facility_id', type: 'uuid', nullable: true })
  fromFacilityId: string | null

  @Column({ name: 'to_facility_id', type: 'uuid', nullable: true })
  toFacilityId: string | null

  @Column({ name: 'from_room_id', type: 'uuid', nullable: true })
  fromRoomId: string | null

  @Column({ name: 'to_room_id', type: 'uuid', nullable: true })
  toRoomId: string | null

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date
}
