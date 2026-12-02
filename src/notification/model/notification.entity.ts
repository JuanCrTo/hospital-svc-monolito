import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { NotificationPriority, NotificationType } from '../constants/notification.constants'

@Entity('notifications')
@Index('idx_notifications_recipient', ['tenantId', 'recipientUserId', 'createdAt'])
@Index('idx_notifications_unread', ['recipientUserId', 'readAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'recipient_user_id', type: 'uuid' })
  recipientUserId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipient_user_id' })
  recipient: UserEntity

  @Column({ name: 'patient_id', type: 'uuid', nullable: true })
  patientId: string | null

  @ManyToOne(() => PatientEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity | null

  @Column({ type: 'varchar', length: 30 })
  type: NotificationType

  @Column({ type: 'varchar', length: 200 })
  title: string

  @Column({ type: 'varchar', length: 2000 })
  body: string

  @Column({ type: 'varchar', length: 500, nullable: true })
  link: string | null

  @Column({ type: 'varchar', length: 10, default: 'normal' })
  priority: NotificationPriority

  @Column({ name: 'resource_type', type: 'varchar', length: 60, nullable: true })
  resourceType: string | null

  @Column({ name: 'resource_id', type: 'uuid', nullable: true })
  resourceId: string | null

  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
