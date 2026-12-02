import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'

@Entity('user_invitations')
@Index('uq_user_invitations_token_hash', ['tokenHash'], { unique: true })
@Index('idx_user_invitations_user_id', ['userId'])
@Index('idx_user_invitations_tenant_id', ['tenantId'])
export class UserInvitation {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'token_hash', type: 'varchar', length: 128 })
  tokenHash: string

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt: Date | null

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: UserEntity | null

  /** `pending` (en cola), `sent` (Mailgun lo aceptó) o `failed` (no salió; el motivo está en `emailError`). */
  @Column({ name: 'email_status', type: 'varchar', length: 10, default: 'pending' })
  emailStatus: 'pending' | 'sent' | 'failed'

  @Column({ name: 'email_error', type: 'varchar', length: 300, nullable: true })
  emailError: string | null

  @Column({ name: 'email_updated_at', type: 'timestamptz', nullable: true })
  emailUpdatedAt: Date | null

  /** `Message-Id` que devolvió Mailgun (sin `<>`); el webhook de rebotes lo usa para encontrar la invitación. */
  @Column({ name: 'provider_message_id', type: 'varchar', length: 255, nullable: true, select: false })
  providerMessageId: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
