import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Payer } from '../../payer/model/payer.entity'
import { ClaimFilingStatus } from '../constants/claims-audit.constants'
import { ClaimFilingInvoice } from './claim-filing-invoice.entity'

/** Radicación (cuenta de cobro) de facturas ante un pagador. */
@Entity('claim_filings')
@Index('idx_claim_filings_payer', ['tenantId', 'payerId', 'status'])
export class ClaimFiling {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'payer_id', type: 'uuid' })
  payerId: string

  @ManyToOne(() => Payer, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payer_id' })
  payer: Payer

  @Column({ type: 'varchar', length: 30 })
  number: string

  @Column({ type: 'varchar', length: 20, default: 'preparada' })
  status: ClaimFilingStatus

  @Column({ name: 'total_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  totalAmount: number

  @Column({ name: 'filing_date', type: 'date', nullable: true })
  filingDate: string | null

  @Column({ name: 'payer_filing_number', type: 'varchar', length: 60, nullable: true })
  payerFilingNumber: string | null

  @Column({ name: 'glosa_deadline', type: 'date', nullable: true })
  glosaDeadline: string | null

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes: string | null

  @Column({ name: 'return_reason', type: 'varchar', length: 1000, nullable: true })
  returnReason: string | null

  @Column({ name: 'audit_started_at', type: 'timestamptz', nullable: true })
  auditStartedAt: Date | null

  @Column({ name: 'returned_at', type: 'timestamptz', nullable: true })
  returnedAt: Date | null

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null

  @Column({ name: 'filed_by', type: 'uuid', nullable: true })
  filedBy: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => ClaimFilingInvoice, item => item.filing)
  invoices: ClaimFilingInvoice[]
}
