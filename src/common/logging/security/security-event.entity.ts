import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

export type SecurityEventType =
  | 'sign_in'
  | 'refresh'
  | 'refresh_reuse'
  | 'logout'
  | 'context_switch'
  | 'password_reset_request'
  | 'password_reset_confirm'
  | 'invitation_accept'
  | 'malware_detected'

export type SecurityEventOutcome = 'success' | 'failure' | 'blocked'

/**
 * Evento de autenticación/sesión. Append-only y encadenado con hash (trigger en BD).
 * A diferencia de audit_logs, no exige hospital: un login fallido o un "olvidé mi contraseña" no tienen tenant.
 */
@Entity('security_events')
export class SecurityEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'event_type', type: 'varchar', length: 50 })
  eventType: SecurityEventType

  @Column({ type: 'varchar', length: 10 })
  outcome: SecurityEventOutcome

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email: string | null

  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId: string | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null

  @Column({ name: 'user_agent', type: 'varchar', length: 300, nullable: true })
  userAgent: string | null

  @Column({ name: 'request_id', type: 'uuid', nullable: true })
  requestId: string | null

  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null

  @Column({ name: 'occurred_at', type: 'timestamptz', default: () => 'now()' })
  occurredAt: Date
}
