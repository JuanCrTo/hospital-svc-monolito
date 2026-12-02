import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Invoice } from './invoice.entity'

@Entity('invoice_lines')
@Index('idx_invoice_lines_invoice', ['invoiceId', 'position'])
export class InvoiceLine {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string

  @ManyToOne(() => Invoice, invoice => invoice.lines, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice

  @Column({ type: 'smallint' })
  position: number

  @Column({ name: 'service_code', type: 'varchar', length: 40 })
  serviceCode: string

  @Column({ type: 'varchar', length: 255 })
  description: string

  @Column({ type: 'integer' })
  quantity: number

  @Column({ name: 'unit_price', type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  unitPrice: number

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  discount: number

  @Column({ name: 'tax_rate', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: decimalTransformer })
  taxRate: number

  @Column({ name: 'tax_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  taxAmount: number

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  total: number

  /** Precio pactado en el convenio (null en facturas al paciente). */
  @Column({ name: 'agreed_price', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  agreedPrice: number | null

  /** Parte a cargo del paciente (copago/cuota moderadora) descontada de la cuenta al pagador. */
  @Column({ name: 'patient_share', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  patientShare: number

  @Column({ name: 'authorization_id', type: 'uuid', nullable: true })
  authorizationId: string | null

  @Column({ name: 'price_override_reason', type: 'varchar', length: 500, nullable: true })
  priceOverrideReason: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
