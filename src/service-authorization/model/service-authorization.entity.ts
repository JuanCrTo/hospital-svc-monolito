import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { InsuranceCoverage } from '../../patient/model/insurance-coverage.entity'
import { ClinicalOrder } from '../../order/model/clinical-order.entity'
import { UserEntity } from '../../user/model/user.entity'
import { AuthorizationChannel, AuthorizationServiceType, AuthorizationStatus } from '../constants/service-authorization.constants'

/** Solicitud de autorización de un servicio ante la EPS/aseguradora del paciente. */
@Entity('service_authorizations')
@Unique('uq_service_authorizations_tenant_number', ['tenantId', 'requestNumber'])
@Index('idx_service_authorizations_patient', ['tenantId', 'patientId', 'createdAt'])
@Index('idx_service_authorizations_status', ['tenantId', 'status'])
export class ServiceAuthorization {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'request_number', type: 'varchar', length: 30 })
  requestNumber: string

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  @Column({ name: 'insurance_coverage_id', type: 'uuid', nullable: true })
  insuranceCoverageId: string | null

  @ManyToOne(() => InsuranceCoverage, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'insurance_coverage_id' })
  insuranceCoverage: InsuranceCoverage | null

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null

  @ManyToOne(() => ClinicalOrder, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_id' })
  order: ClinicalOrder | null

  @Column({ name: 'service_type', type: 'varchar', length: 30 })
  serviceType: AuthorizationServiceType

  @Column({ name: 'service_code', type: 'varchar', length: 40 })
  serviceCode: string

  @Column({ name: 'service_name', type: 'varchar', length: 255 })
  serviceName: string

  @Column({ type: 'integer', default: 1 })
  quantity: number

  @Column({ type: 'varchar', length: 2000 })
  justification: string

  @Column({ type: 'varchar', length: 20, default: 'requested' })
  status: AuthorizationStatus

  @Column({ type: 'varchar', length: 20 })
  channel: AuthorizationChannel

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'requested_by' })
  requestedByUser: UserEntity

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'reviewed_by' })
  reviewedByUser: UserEntity | null

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null

  /** Código de autorización emitido por la EPS/aseguradora. */
  @Column({ name: 'authorization_code', type: 'varchar', length: 60, nullable: true })
  authorizationCode: string | null

  @Column({ name: 'approved_quantity', type: 'integer', nullable: true })
  approvedQuantity: number | null

  @Column({ name: 'valid_from', type: 'date', nullable: true })
  validFrom: string | null

  @Column({ name: 'valid_to', type: 'date', nullable: true })
  validTo: string | null

  @Column({ name: 'decision_notes', type: 'varchar', length: 1000, nullable: true })
  decisionNotes: string | null

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null

  @Column({ name: 'cancel_reason', type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null

  /** Cantidad ya facturada (nunca supera la aprobada; se consume al emitir la factura al pagador). */
  @Column({ name: 'consumed_quantity', type: 'integer', default: 0 })
  consumedQuantity: number

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
