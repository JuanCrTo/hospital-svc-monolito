import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { ContactChannelStatus, ContactChannelType } from '../constants/contact.constants'

/** Canal de atención publicado por el hospital (líneas, correos, WhatsApp, urgencias). */
@Entity('contact_channels')
@Index('idx_contact_channels_tenant', ['tenantId', 'status', 'displayOrder'])
export class ContactChannel {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  /** Null = canal institucional (aplica a todas las sedes). */
  @Column({ name: 'facility_id', type: 'uuid', nullable: true })
  facilityId: string | null

  @ManyToOne(() => Facility, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'facility_id' })
  facility: Facility | null

  @Column({ type: 'varchar', length: 20 })
  type: ContactChannelType

  @Column({ type: 'varchar', length: 120 })
  label: string

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone: string | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email: string | null

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null

  @Column({ type: 'varchar', length: 120, nullable: true })
  availability: string | null

  @Column({ name: 'is_emergency', type: 'boolean', default: false })
  isEmergency: boolean

  @Column({ name: 'display_order', type: 'smallint', default: 0 })
  displayOrder: number

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: ContactChannelStatus

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
