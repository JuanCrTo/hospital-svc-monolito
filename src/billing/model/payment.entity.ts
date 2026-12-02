import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { PaymentChannel, PaymentMethod, PaymentStatus } from '../constants/billing.constants'
import { Invoice } from './invoice.entity'

@Entity('payments')
@Index('idx_payments_invoice', ['invoiceId', 'createdAt'])
@Index('idx_payments_patient', ['tenantId', 'patientId', 'createdAt'])
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string

  @ManyToOne(() => Invoice, invoice => invoice.payments, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice: Invoice

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  /** Número de recibo; solo para pagos aprobados. */
  @Column({ name: 'receipt_number', type: 'varchar', length: 30, nullable: true })
  receiptNumber: string | null

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number

  @Column({ type: 'char', length: 3, default: 'COP' })
  currency: string

  @Column({ type: 'varchar', length: 20 })
  method: PaymentMethod

  @Column({ type: 'varchar', length: 20 })
  status: PaymentStatus

  @Column({ type: 'varchar', length: 20 })
  channel: PaymentChannel

  /** Referencia externa (voucher, id de transacción de la pasarela, consignación). */
  @Column({ type: 'varchar', length: 120, nullable: true })
  reference: string | null

  @Column({ name: 'failure_reason', type: 'varchar', length: 255, nullable: true })
  failureReason: string | null

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null

  @Column({ name: 'received_by', type: 'uuid', nullable: true })
  receivedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'received_by' })
  receivedByUser: UserEntity | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  /** Pagos en línea: una clave = un solo cobro (se reenvía a la pasarela). */
  @Column({ name: 'idempotency_key', type: 'varchar', length: 100, nullable: true })
  idempotencyKey: string | null

  @Column({ name: 'gateway_requested_at', type: 'timestamptz', nullable: true })
  gatewayRequestedAt: Date | null

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt: Date | null
}
