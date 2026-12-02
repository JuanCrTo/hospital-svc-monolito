import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { InsuranceCoverage } from '../../patient/model/insurance-coverage.entity'
import { Appointment } from '../../appointment/model/appointment.entity'
import { UserEntity } from '../../user/model/user.entity'
import { InvoiceStatus } from '../constants/billing.constants'
import { InvoiceLine } from './invoice-line.entity'
import { Payment } from './payment.entity'

@Entity('invoices')
@Index('idx_invoices_patient', ['tenantId', 'patientId', 'createdAt'])
@Index('idx_invoices_status', ['tenantId', 'status'])
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  @ManyToOne(() => Facility, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'facility_id' })
  facility: Facility

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  /** Consecutivo legal; se asigna al emitir (los borradores no tienen número). */
  @Column({ type: 'varchar', length: 30, nullable: true })
  number: string | null

  @Column({ type: 'varchar', length: 20, default: 'draft' })
  status: InvoiceStatus

  @Column({ type: 'char', length: 3, default: 'COP' })
  currency: string

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  subtotal: number

  @Column({ name: 'discount_total', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  discountTotal: number

  @Column({ name: 'tax_total', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  taxTotal: number

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  total: number

  @Column({ name: 'amount_paid', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  amountPaid: number

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  balance: number

  /** Destinatario: el paciente o el pagador (EPS) según su convenio. */
  @Column({ name: 'bill_to', type: 'varchar', length: 10, default: 'patient' })
  billTo: 'patient' | 'payer'

  @Column({ name: 'payer_id', type: 'uuid', nullable: true })
  payerId: string | null

  @Column({ name: 'agreement_id', type: 'uuid', nullable: true })
  agreementId: string | null

  /** Las facturas de una misma atención (cuenta a la EPS + copago del paciente) comparten grupo. */
  @Column({ name: 'account_group_id', type: 'uuid', nullable: true })
  accountGroupId: string | null

  /** Suma de notas crédito aplicadas. Saldo = total − pagado − acreditado. */
  @Column({ name: 'credited_total', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  creditedTotal: number

  @Column({ name: 'appointment_id', type: 'uuid', nullable: true })
  appointmentId: string | null

  @ManyToOne(() => Appointment, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'appointment_id' })
  appointment: Appointment | null

  @Column({ name: 'insurance_coverage_id', type: 'uuid', nullable: true })
  insuranceCoverageId: string | null

  @ManyToOne(() => InsuranceCoverage, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'insurance_coverage_id' })
  insuranceCoverage: InsuranceCoverage | null

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes: string | null

  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt: Date | null

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate: string | null

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null

  @Column({ name: 'voided_at', type: 'timestamptz', nullable: true })
  voidedAt: Date | null

  @Column({ name: 'voided_by', type: 'uuid', nullable: true })
  voidedBy: string | null

  @Column({ name: 'void_reason', type: 'varchar', length: 500, nullable: true })
  voidReason: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => InvoiceLine, line => line.invoice)
  lines: InvoiceLine[]

  @OneToMany(() => Payment, payment => payment.invoice)
  payments: Payment[]
}
