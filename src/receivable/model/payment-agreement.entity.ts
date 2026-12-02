import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { Payer } from '../../payer/model/payer.entity'
import { UserEntity } from '../../user/model/user.entity'
import { AgreementFrequency, AgreementStatus, DebtorType } from '../constants/receivable.constants'
import { PaymentAgreementInvoice } from './payment-agreement-invoice.entity'
import { PaymentAgreementInstallment } from './payment-agreement-installment.entity'

/** Acuerdo de pago sobre facturas abiertas de un deudor. */
@Entity('payment_agreements')
@Unique('uq_payment_agreements_tenant_number', ['tenantId', 'number'])
@Index('idx_payment_agreements_status', ['tenantId', 'status'])
export class PaymentAgreement {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ type: 'varchar', length: 30 })
  number: string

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

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: AgreementStatus

  @Column({ name: 'total_amount', type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  totalAmount: number

  @Column({ name: 'installments_count', type: 'smallint' })
  installmentsCount: number

  @Column({ type: 'varchar', length: 10 })
  frequency: AgreementFrequency

  @Column({ name: 'first_due_date', type: 'date' })
  firstDueDate: string

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes: string | null

  @Column({ name: 'defaulted_at', type: 'timestamptz', nullable: true })
  defaultedAt: Date | null

  @Column({ name: 'fulfilled_at', type: 'timestamptz', nullable: true })
  fulfilledAt: Date | null

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy: string | null

  @Column({ name: 'cancel_reason', type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => PaymentAgreementInvoice, item => item.agreement)
  invoices: PaymentAgreementInvoice[]

  @OneToMany(() => PaymentAgreementInstallment, item => item.agreement)
  installments: PaymentAgreementInstallment[]
}
