import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

/** Versión inmutable de un antecedente (la escribe el trigger background_snapshot en cada alta/cambio/anulación). */
@Entity('patient_background_versions')
export class PatientBackgroundVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'background_id', type: 'uuid' })
  backgroundId: string

  @Column({ type: 'integer' })
  version: number

  @Column({ name: 'change_type', type: 'varchar', length: 10 })
  changeType: 'create' | 'update' | 'void'

  @Column({ type: 'varchar', length: 20 })
  status: string

  @Column({ type: 'varchar', length: 2000, nullable: true })
  notes: string | null

  @Column({ name: 'void_reason', type: 'varchar', length: 500, nullable: true })
  voidReason: string | null

  @Column({ name: 'changed_by', type: 'uuid' })
  changedBy: string

  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date
}
