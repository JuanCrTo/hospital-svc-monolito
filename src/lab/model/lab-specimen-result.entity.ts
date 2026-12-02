import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { LabResult } from '../../order/model/lab-result.entity'
import { LabResultStage } from '../constants/lab.constants'
import { LabSpecimen } from './lab-specimen.entity'
import { LabAnalyte } from './lab-analyte.entity'

/** Puente entre lab_results (order) y la muestra/analito del laboratorio. */
@Entity('lab_specimen_results')
@Index('uq_lab_specimen_results_result', ['labResultId'], { unique: true })
@Index('idx_lab_specimen_results_specimen', ['specimenId', 'stage'])
export class LabSpecimenResult {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'specimen_id', type: 'uuid' })
  specimenId: string

  @ManyToOne(() => LabSpecimen, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'specimen_id' })
  specimen: LabSpecimen

  @Column({ name: 'lab_result_id', type: 'uuid' })
  labResultId: string

  @ManyToOne(() => LabResult, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'lab_result_id' })
  labResult: LabResult

  @Column({ name: 'analyte_id', type: 'uuid' })
  analyteId: string

  @ManyToOne(() => LabAnalyte, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'analyte_id' })
  analyte: LabAnalyte

  @Column({ type: 'varchar', length: 20 })
  stage: LabResultStage

  @Column({ name: 'is_critical', type: 'boolean', default: false })
  isCritical: boolean

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
