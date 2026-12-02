import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { FollowUpTaskStoredStatus, FollowUpTaskType } from '../constants/follow-up.constants'
import { FollowUpPlan } from './follow-up-plan.entity'

/** Tarea / hito de un plan de seguimiento. */
@Entity('follow_up_tasks')
@Index('idx_follow_up_tasks_assignee_due', ['tenantId', 'assignedTo', 'status', 'dueDate'])
@Index('idx_follow_up_tasks_plan', ['planId', 'dueDate'])
@Index('idx_follow_up_tasks_patient', ['tenantId', 'patientId', 'dueDate'])
export class FollowUpTask {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'plan_id', type: 'uuid' })
  planId: string

  @ManyToOne(() => FollowUpPlan, plan => plan.tasks, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'plan_id' })
  plan: FollowUpPlan

  /** Desnormalizado para consultas por paciente (portal y línea de tiempo). */
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  @Column({ name: 'task_type', type: 'varchar', length: 30 })
  taskType: FollowUpTaskType

  @Column({ type: 'varchar', length: 200 })
  title: string

  @Column({ type: 'varchar', length: 2000, nullable: true })
  description: string | null

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string

  @Column({ name: 'assigned_to', type: 'uuid' })
  assignedTo: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assigned_to' })
  assignee: UserEntity

  @Column({ type: 'varchar', length: 20, default: 'pendiente' })
  status: FollowUpTaskStoredStatus

  @Column({ type: 'text', nullable: true })
  result: string | null

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null

  @Column({ name: 'completed_by', type: 'uuid', nullable: true })
  completedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'completed_by' })
  completedByUser: UserEntity | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
