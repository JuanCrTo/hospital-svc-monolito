import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import { CertificationKind } from '../constants/equipment.constants'

/** Calibración / certificación / verificación del equipo con su vencimiento. Solo se agregan registros (inmutable en BD). */
@Entity('equipment_certifications')
@Index('idx_equipment_certifications_equipment', ['equipmentId', 'kind', 'validUntil'])
export class EquipmentCertification {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'equipment_id', type: 'uuid' })
  equipmentId: string

  @Column({ type: 'varchar', length: 30 })
  kind: CertificationKind

  @Column({ name: 'certificate_number', type: 'varchar', length: 100 })
  certificateNumber: string

  @Column({ name: 'issued_by', type: 'varchar', length: 200 })
  issuedBy: string

  @Column({ name: 'performed_at', type: 'date' })
  performedAt: string

  @Column({ name: 'valid_until', type: 'date' })
  validUntil: string

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
