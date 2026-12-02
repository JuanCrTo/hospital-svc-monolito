import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/** Historial inmutable de creación, modificaciones, horarios y cambios de estado de un servicio. */
@Entity('hospital_service_history')
@Index('idx_hospital_service_history_service', ['serviceId', 'changedAt'])
export class HospitalServiceHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'service_id', type: 'uuid' })
  serviceId: string

  @Column({ name: 'event_type', type: 'varchar', length: 10 })
  eventType: 'created' | 'updated' | 'status'

  @Column({ name: 'from_status', type: 'varchar', length: 10, nullable: true })
  fromStatus: string | null

  @Column({ name: 'to_status', type: 'varchar', length: 10, nullable: true })
  toStatus: string | null

  @Column({ type: 'jsonb' })
  snapshot: Record<string, unknown>

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date
}
