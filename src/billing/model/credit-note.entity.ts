import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'

/** Nota crédito: ajuste numerado e inmutable sobre una factura emitida (sustituye a la anulación). */
@Entity('credit_notes')
export class CreditNote {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @Column({ name: 'facility_id', type: 'uuid' }) facilityId: string
  @Column({ name: 'invoice_id', type: 'uuid' }) invoiceId: string
  @Column({ type: 'varchar', length: 30 }) number: string
  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer }) amount: number
  @Column({ type: 'varchar', length: 500 }) reason: string
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date
}
