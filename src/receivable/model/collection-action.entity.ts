import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { Payer } from '../../payer/model/payer.entity'
import { Invoice } from '../../billing/model/invoice.entity'
import { UserEntity } from '../../user/model/user.entity'
import { CollectionActionResult, CollectionActionType, DebtorType } from '../constants/receivable.constants'
import { PaymentAgreement } from './payment-agreement.entity'

/** Gestión de cobro (append-only). */
@Entity('collection_actions')
@Index('idx_collection_actions_debtor', ['tenantId', 'debtorType', 'payerId', 'patientId', 'performedAt'])
@Index('idx_collection_actions_next_contact', ['tenantId', 'nextContactDate'])
export class CollectionAction {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'debtor_type', type: 'varchar', length: 10 })
  debtorType: DebtorType

  @Column({ name: 'payer_id', type: 'uuid', nullable: true })
  payerId: string | null

  @ManyToOne(() => Payer, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payer_id' })
  payer: Payer | null

  @Column({ name: 'patient_id', type: 'uuid', nullable: true })
  patientId: string | null

  @ManyToOne(() => PatientEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity | null

  @Column({ name: 'invoice_id', type: 'uuid', nullable: true })
  invoiceId: string | null

  @ManyToOne(() => Invoice, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice | null

  @Column({ name: 'agreement_id', type: 'uuid', nullable: true })
  agreementId: string | null

  @ManyToOne(() => PaymentAgreement, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agreement_id' })
  agreement: PaymentAgreement | null

  @Column({ type: 'varchar', length: 30 })
  type: CollectionActionType

  @Column({ type: 'varchar', length: 30 })
  result: CollectionActionResult

  @Column({ type: 'varchar', length: 2000 })
  notes: string

  @Column({ name: 'contact_name', type: 'varchar', length: 200, nullable: true })
  contactName: string | null

  @Column({ name: 'performed_at', type: 'timestamptz' })
  performedAt: Date

  @Column({ name: 'next_contact_date', type: 'date', nullable: true })
  nextContactDate: string | null

  @Column({ name: 'responsible_user_id', type: 'uuid' })
  responsibleUserId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'responsible_user_id' })
  responsibleUser: UserEntity

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
