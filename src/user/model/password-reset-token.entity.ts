import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { UserEntity } from './user.entity'

export type PasswordResetOrigin = 'self' | 'admin'
export type PasswordResetEmailStatus = 'pending' | 'sent' | 'failed'

/** Token de restablecimiento de contraseña de UN SOLO USO. Solo se guarda su hash SHA-256. */
@Entity('password_reset_tokens')
@Index('idx_password_reset_tokens_user', ['userId', 'createdAt'])
export class PasswordResetToken {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity

  @Column({ name: 'token_hash', type: 'char', length: 64, unique: true })
  tokenHash: string

  @Column({ type: 'varchar', length: 10 })
  origin: PasswordResetOrigin

  /** Administrador que lo solicitó (null si lo pidió el propio usuario). */
  @Column({ name: 'requested_by', type: 'uuid', nullable: true })
  requestedBy: string | null

  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null

  /**
   * Estado del correo con el enlace (lo escribe el consumidor de correos). Solo para auditoría/soporte interno: el
   * endpoint público nunca lo expone. NULL en tokens anteriores a su registro.
   */
  @Column({ name: 'email_status', type: 'varchar', length: 10, nullable: true, default: 'pending' })
  emailStatus: PasswordResetEmailStatus | null

  /** Motivo del fallo (máx. 300 caracteres), sin el enlace ni el token. */
  @Column({ name: 'email_error', type: 'varchar', length: 300, nullable: true })
  emailError: string | null

  @Column({ name: 'email_updated_at', type: 'timestamptz', nullable: true })
  emailUpdatedAt: Date | null

  /** `Message-Id` que devolvió Mailgun (sin `<>`); el webhook de rebotes lo usa para marcar `failed`. */
  @Column({ name: 'provider_message_id', type: 'varchar', length: 255, nullable: true, select: false })
  providerMessageId: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
