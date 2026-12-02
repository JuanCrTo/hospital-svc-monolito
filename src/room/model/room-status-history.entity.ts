import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/** Historial inmutable de estados del consultorio (lo escribe el trigger `room_status_log`). */
@Entity('room_status_history')
@Index('idx_room_status_history_room', ['roomId', 'changedAt'])
export class RoomStatusHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'room_id', type: 'uuid' })
  roomId: string

  @Column({ name: 'from_status', type: 'varchar', length: 20, nullable: true })
  fromStatus: string | null

  @Column({ name: 'to_status', type: 'varchar', length: 20 })
  toStatus: string

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null

  @Column({ name: 'valid_until', type: 'timestamptz', nullable: true })
  validUntil: Date | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date
}
