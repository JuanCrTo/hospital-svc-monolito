import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { LabSection, LabSpecimenType } from '../constants/lab.constants'
import { LabAnalyte } from './lab-analyte.entity'

/** Examen del catálogo de laboratorio (por tenant). */
@Entity('lab_tests')
@Index('uq_lab_tests_tenant_code', ['tenantId', 'code'], { unique: true })
export class LabTest {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ type: 'varchar', length: 40 })
  code: string

  @Column({ type: 'varchar', length: 255 })
  name: string

  @Column({ type: 'varchar', length: 30 })
  section: LabSection

  @Column({ name: 'specimen_type', type: 'varchar', length: 30 })
  specimenType: LabSpecimenType

  @Column({ type: 'varchar', length: 120, nullable: true })
  container: string | null

  @Column({
    name: 'volume_ml',
    type: 'numeric',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) }
  })
  volumeMl: number | null

  @Column({ name: 'fasting_required', type: 'boolean', default: false })
  fastingRequired: boolean

  @Column({ name: 'tat_hours', type: 'integer' })
  tatHours: number

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => LabAnalyte, analyte => analyte.test)
  analytes: LabAnalyte[]
}
