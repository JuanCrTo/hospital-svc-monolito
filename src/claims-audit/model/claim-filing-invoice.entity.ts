import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Invoice } from '../../billing/model/invoice.entity'
import { ClaimFiling } from './claim-filing.entity'

/** Factura incluida en una radicación (valor congelado al incluirla). */
@Entity('claim_filing_invoices')
@Index('idx_claim_filing_invoices_filing', ['filingId'])
export class ClaimFilingInvoice {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'filing_id', type: 'uuid' })
  filingId: string

  @ManyToOne(() => ClaimFiling, filing => filing.invoices, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'filing_id' })
  filing: ClaimFiling

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string

  @ManyToOne(() => Invoice, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice

  @Column({ name: 'invoice_number', type: 'varchar', length: 30, nullable: true })
  invoiceNumber: string | null

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number

  /** false cuando la radicación fue devuelta: libera la factura para otra radicación. */
  @Column({ type: 'boolean', default: true })
  active: boolean

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
