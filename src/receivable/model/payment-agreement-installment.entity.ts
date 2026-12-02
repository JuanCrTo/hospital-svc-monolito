import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Payment } from '../../billing/model/payment.entity'
import { InstallmentStatus } from '../constants/receivable.constants'
import { PaymentAgreement } from './payment-agreement.entity'

/** Cuota de un acuerdo de pago. */
@Entity('payment_agreement_installments')
@Unique('uq_payment_agreement_installments_number', ['agreementId', 'number'])
@Index('idx_payment_agreement_installments_due', ['tenantId', 'status', 'dueDate'])
export class PaymentAgreementInstallment {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'agreement_id', type: 'uuid' })
  agreementId: string

  @ManyToOne(() => PaymentAgreement, agreement => agreement.installments, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agreement_id' })
  agreement: PaymentAgreement

  @Column({ type: 'smallint' })
  number: number

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status: InstallmentStatus

  @Column({ name: 'payment_id', type: 'uuid', nullable: true })
  paymentId: string | null

  @ManyToOne(() => Payment, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_id' })
  payment: Payment | null

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null

  @Column({ name: 'paid_marked_by', type: 'uuid', nullable: true })
  paidMarkedBy: string | null
}
