import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { LabTest } from './lab-test.entity'
import { LabReferenceRange } from './lab-reference-range.entity'

/** Analito (parámetro medido) de un examen. */
@Entity('lab_analytes')
@Index('uq_lab_analytes_test_code', ['testId', 'code'], { unique: true })
export class LabAnalyte {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'test_id', type: 'uuid' })
  testId: string

  @ManyToOne(() => LabTest, test => test.analytes, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'test_id' })
  test: LabTest

  @Column({ type: 'varchar', length: 40 })
  code: string

  @Column({ type: 'varchar', length: 255 })
  name: string

  @Column({ type: 'varchar', length: 40, nullable: true })
  unit: string | null

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  sortOrder: number

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => LabReferenceRange, range => range.analyte, { cascade: true })
  ranges: LabReferenceRange[]
}
