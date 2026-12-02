import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { GlosaEventType, GlosaStatus } from '../constants/claims-audit.constants'
import { ClaimGlosa } from './claim-glosa.entity'

/** Historial append-only de una glosa (trigger prevent_modification en BD). */
@Entity('claim_glosa_events')
@Index('idx_claim_glosa_events_glosa', ['glosaId', 'createdAt'])
export class ClaimGlosaEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'glosa_id', type: 'uuid' })
  glosaId: string

  @ManyToOne(() => ClaimGlosa, glosa => glosa.events, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'glosa_id' })
  glosa: ClaimGlosa

  @Column({ name: 'event_type', type: 'varchar', length: 20 })
  eventType: GlosaEventType

  @Column({ name: 'from_status', type: 'varchar', length: 20, nullable: true })
  fromStatus: GlosaStatus | null

  @Column({ name: 'to_status', type: 'varchar', length: 20 })
  toStatus: GlosaStatus

  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  amount: number | null

  @Column({ type: 'varchar', length: 4000, nullable: true })
  notes: string | null

  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null

  @Column({ name: 'actor_id', type: 'uuid' })
  actorId: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
