import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Invoice } from '../../billing/model/invoice.entity'
import { InvoiceLine } from '../../billing/model/invoice-line.entity'
import { GlosaConceptCode, GlosaResponseCode, GlosaStatus } from '../constants/claims-audit.constants'
import { ClaimFiling } from './claim-filing.entity'
import { ClaimFilingInvoice } from './claim-filing-invoice.entity'
import { ClaimGlosaEvent } from './claim-glosa-event.entity'

/** Glosa formulada por el pagador sobre una factura radicada (total o por línea). */
@Entity('claim_glosas')
@Index('idx_claim_glosas_filing', ['tenantId', 'filingId', 'status'])
@Index('idx_claim_glosas_invoice', ['tenantId', 'invoiceId'])
export class ClaimGlosa {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'filing_id', type: 'uuid' })
  filingId: string

  @ManyToOne(() => ClaimFiling, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'filing_id' })
  filing: ClaimFiling

  @Column({ name: 'filing_invoice_id', type: 'uuid' })
  filingInvoiceId: string

  @ManyToOne(() => ClaimFilingInvoice, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'filing_invoice_id' })
  filingInvoice: ClaimFilingInvoice

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string

  @ManyToOne(() => Invoice, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice

  @Column({ name: 'invoice_line_id', type: 'uuid', nullable: true })
  invoiceLineId: string | null

  @ManyToOne(() => InvoiceLine, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_line_id' })
  invoiceLine: InvoiceLine | null

  @Column({ name: 'concept_code', type: 'smallint' })
  conceptCode: GlosaConceptCode

  @Column({ name: 'specific_code', type: 'varchar', length: 3 })
  specificCode: string

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number

  @Column({ name: 'payer_observation', type: 'varchar', length: 2000 })
  payerObservation: string

  @Column({ type: 'varchar', length: 20, default: 'abierta' })
  status: GlosaStatus

  @Column({ name: 'notified_at', type: 'date' })
  notifiedAt: string

  @Column({ name: 'response_deadline', type: 'date' })
  responseDeadline: string

  /** Formulada después del plazo del pagador (Ley 1438 art. 57). */
  @Column({ type: 'boolean', default: false })
  extemporaneous: boolean

  @Column({ name: 'response_code', type: 'varchar', length: 3, nullable: true })
  responseCode: GlosaResponseCode | null

  @Column({ name: 'accepted_amount', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  acceptedAmount: number | null

  @Column({ name: 'rejected_amount', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  rejectedAmount: number | null

  @Column({ name: 'response_justification', type: 'varchar', length: 4000, nullable: true })
  responseJustification: string | null

  @Column({ name: 'response_supports', type: 'varchar', length: 2000, nullable: true })
  responseSupports: string | null

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null

  @Column({ name: 'responded_by', type: 'uuid', nullable: true })
  respondedBy: string | null

  @Column({ name: 'decision_notes', type: 'varchar', length: 2000, nullable: true })
  decisionNotes: string | null

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt: Date | null

  @Column({ name: 'decided_by', type: 'uuid', nullable: true })
  decidedBy: string | null

  @Column({ name: 'conciliation_recognized_amount', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  conciliationRecognizedAmount: number | null

  @Column({ name: 'conciliation_accepted_amount', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  conciliationAcceptedAmount: number | null

  @Column({ name: 'conciliation_minutes', type: 'text', nullable: true })
  conciliationMinutes: string | null

  @Column({ name: 'conciliated_at', type: 'timestamptz', nullable: true })
  conciliatedAt: Date | null

  @Column({ name: 'conciliated_by', type: 'uuid', nullable: true })
  conciliatedBy: string | null

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => ClaimGlosaEvent, event => event.glosa)
  events: ClaimGlosaEvent[]
}
