import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Facility } from '../../facility/model/facility.entity'
import { Tenant } from '../../tenant/model/tenant.entity'
import { RoomStatus, RoomType } from '../constants/room.constants'

/** Consultorio / sala de atención ambulatoria de una sede. El estado lo gobierna el trigger `room_guard` de la BD. */
@Entity('rooms')
@Unique('uq_rooms_tenant_facility_code', ['tenantId', 'facilityId', 'code'])
@Index('idx_rooms_tenant_facility_status', ['tenantId', 'facilityId', 'status'])
export class Room {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  @ManyToOne(() => Facility, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'facility_id' })
  facility: Facility

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null

  @Column({ type: 'varchar', length: 30 })
  code: string

  @Column({ type: 'varchar', length: 200 })
  name: string

  @Column({ name: 'room_type', type: 'varchar', length: 30 })
  roomType: RoomType

  @Column({ type: 'varchar', length: 20, nullable: true })
  floor: string | null

  @Column({ type: 'varchar', length: 200, nullable: true })
  location: string | null

  @Column({ type: 'smallint', default: 1 })
  capacity: number

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  equipment: string[]

  @Column({ name: 'is_accessible', type: 'boolean', default: false })
  isAccessible: boolean

  @Column({ name: 'accessibility_notes', type: 'varchar', length: 300, nullable: true })
  accessibilityNotes: string | null

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: RoomStatus

  @Column({ name: 'status_reason', type: 'varchar', length: 300, nullable: true })
  statusReason: string | null

  @Column({ name: 'status_until', type: 'timestamptz', nullable: true })
  statusUntil: Date | null

  @Column({ name: 'status_changed_at', type: 'timestamptz' })
  statusChangedAt: Date

  @Column({ name: 'status_changed_by', type: 'uuid', nullable: true })
  statusChangedBy: string | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
