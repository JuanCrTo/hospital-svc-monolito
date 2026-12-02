import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Invoice } from '../../billing/model/invoice.entity'
import { PaymentAgreement } from './payment-agreement.entity'

/** Factura incluida en un acuerdo, con el saldo al momento de pactar. */
@Entity('payment_agreement_invoices')
@Unique('uq_payment_agreement_invoices', ['agreementId', 'invoiceId'])
@Index('idx_payment_agreement_invoices_invoice', ['tenantId', 'invoiceId'])
export class PaymentAgreementInvoice {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'agreement_id', type: 'uuid' })
  agreementId: string

  @ManyToOne(() => PaymentAgreement, agreement => agreement.invoices, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agreement_id' })
  agreement: PaymentAgreement

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string

  @ManyToOne(() => Invoice, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice

  @Column({ name: 'balance_at_agreement', type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  balanceAtAgreement: number
}
