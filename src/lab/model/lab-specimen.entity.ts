import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { ClinicalOrder } from '../../order/model/clinical-order.entity'
import { LabRejectionReason, LabSpecimenStatus, LabSpecimenType } from '../constants/lab.constants'
import { LabTest } from './lab-test.entity'

/** Muestra (espécimen) de laboratorio asociada a una orden. */
@Entity('lab_specimens')
@Index('uq_lab_specimens_tenant_accession', ['tenantId', 'accessionNumber'], { unique: true })
@Index('idx_lab_specimens_facility_status', ['tenantId', 'facilityId', 'status'])
@Index('idx_lab_specimens_order', ['orderId'])
export class LabSpecimen {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string

  @ManyToOne(() => ClinicalOrder, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_id' })
  order: ClinicalOrder

  @Column({ name: 'test_id', type: 'uuid' })
  testId: string

  @ManyToOne(() => LabTest, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'test_id' })
  test: LabTest

  @Column({ name: 'accession_number', type: 'varchar', length: 30 })
  accessionNumber: string

  @Column({ name: 'specimen_type', type: 'varchar', length: 30 })
  specimenType: LabSpecimenType

  @Column({ type: 'varchar', length: 120, nullable: true })
  container: string | null

  @Column({ type: 'varchar', length: 20, default: 'pendiente_toma' })
  status: LabSpecimenStatus

  @Column({ name: 'collected_by', type: 'uuid', nullable: true })
  collectedBy: string | null

  @Column({ name: 'collected_at', type: 'timestamptz', nullable: true })
  collectedAt: Date | null

  @Column({ name: 'received_by', type: 'uuid', nullable: true })
  receivedBy: string | null

  @Column({ name: 'received_at', type: 'timestamptz', nullable: true })
  receivedAt: Date | null

  @Column({ name: 'processing_started_at', type: 'timestamptz', nullable: true })
  processingStartedAt: Date | null

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt: Date | null

  @Column({ name: 'rejected_by', type: 'uuid', nullable: true })
  rejectedBy: string | null

  @Column({ name: 'rejected_at', type: 'timestamptz', nullable: true })
  rejectedAt: Date | null

  @Column({ name: 'rejection_reason', type: 'varchar', length: 30, nullable: true })
  rejectionReason: LabRejectionReason | null

  @Column({ name: 'rejection_notes', type: 'varchar', length: 500, nullable: true })
  rejectionNotes: string | null

  /** Muestra rechazada que esta nueva toma reemplaza. */
  @Column({ name: 'recollection_of_id', type: 'uuid', nullable: true })
  recollectionOfId: string | null

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
