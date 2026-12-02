import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { PqrsChannel, PqrsPriority, PqrsStatus, PqrsType } from '../constants/pqrs.constants'
import { PqrsMessage } from './pqrs-message.entity'

@Entity('pqrs_requests')
@Unique('uq_pqrs_requests_tenant_number', ['tenantId', 'filedNumber'])
@Index('idx_pqrs_requests_patient', ['tenantId', 'patientId', 'createdAt'])
@Index('idx_pqrs_requests_status_due', ['tenantId', 'status', 'dueDate'])
export class PqrsRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'facility_id', type: 'uuid', nullable: true })
  facilityId: string | null

  @ManyToOne(() => Facility, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'facility_id' })
  facility: Facility | null

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  /** Número de radicado entregado al ciudadano. */
  @Column({ name: 'filed_number', type: 'varchar', length: 30 })
  filedNumber: string

  @Column({ type: 'varchar', length: 20 })
  type: PqrsType

  @Column({ type: 'varchar', length: 20 })
  channel: PqrsChannel

  @Column({ type: 'varchar', length: 200 })
  subject: string

  @Column({ type: 'text' })
  description: string

  @Column({ type: 'varchar', length: 20, default: 'radicada' })
  status: PqrsStatus

  @Column({ type: 'varchar', length: 10, default: 'normal' })
  priority: PqrsPriority

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string

  @Column({ name: 'assigned_to', type: 'uuid', nullable: true })
  assignedTo: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assigned_to' })
  assignee: UserEntity | null

  @Column({ type: 'text', nullable: true })
  response: string | null

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null

  @Column({ name: 'responded_by', type: 'uuid', nullable: true })
  respondedBy: string | null

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null

  @Column({ name: 'satisfaction_rating', type: 'smallint', nullable: true })
  satisfactionRating: number | null

  @Column({ name: 'satisfaction_comment', type: 'varchar', length: 1000, nullable: true })
  satisfactionComment: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => PqrsMessage, message => message.pqrs)
  messages: PqrsMessage[]
}
