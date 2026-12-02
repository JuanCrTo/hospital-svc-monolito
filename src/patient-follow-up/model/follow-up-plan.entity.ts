import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import { FollowUpCategory, FollowUpPlanStatus } from '../constants/follow-up.constants'
import { FollowUpTask } from './follow-up-task.entity'

/** Plan de seguimiento / cuidado de un paciente para un problema concreto. */
@Entity('follow_up_plans')
@Index('idx_follow_up_plans_patient', ['tenantId', 'patientId', 'status'])
@Index('idx_follow_up_plans_responsible', ['tenantId', 'responsibleUserId', 'status'])
export class FollowUpPlan {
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

  @Column({ name: 'encounter_id', type: 'uuid', nullable: true })
  encounterId: string | null

  @ManyToOne(() => Encounter, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'encounter_id' })
  encounter: Encounter | null

  @Column({ type: 'varchar', length: 30 })
  category: FollowUpCategory

  @Column({ type: 'varchar', length: 200 })
  title: string

  @Column({ type: 'text' })
  goal: string

  /** Código CIE-10 opcional. */
  @Column({ name: 'diagnosis_code', type: 'varchar', length: 10, nullable: true })
  diagnosisCode: string | null

  @Column({ name: 'diagnosis_description', type: 'varchar', length: 255, nullable: true })
  diagnosisDescription: string | null

  @Column({ name: 'responsible_user_id', type: 'uuid' })
  responsibleUserId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'responsible_user_id' })
  responsible: UserEntity

  @Column({ name: 'start_date', type: 'date' })
  startDate: string

  @Column({ name: 'expected_end_date', type: 'date', nullable: true })
  expectedEndDate: string | null

  @Column({ type: 'varchar', length: 20, default: 'activo' })
  status: FollowUpPlanStatus

  @Column({ name: 'status_reason', type: 'varchar', length: 500, nullable: true })
  statusReason: string | null

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => FollowUpTask, task => task.plan)
  tasks: FollowUpTask[]
}
