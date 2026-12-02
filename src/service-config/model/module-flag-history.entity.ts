import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/** Historial inmutable de activaciones/desactivaciones de módulos (lo escribe el trigger de la BD). */
@Entity('module_flag_history')
@Index('idx_module_flag_history_tenant', ['tenantId', 'module', 'changedAt'])
export class ModuleFlagHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'flag_id', type: 'uuid' })
  flagId: string

  @Column({ name: 'facility_id', type: 'uuid', nullable: true })
  facilityId: string | null

  @Column({ type: 'varchar', length: 30 })
  module: string

  @Column({ name: 'from_enabled', type: 'boolean', nullable: true })
  fromEnabled: boolean | null

  @Column({ name: 'to_enabled', type: 'boolean' })
  toEnabled: boolean

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date
}
