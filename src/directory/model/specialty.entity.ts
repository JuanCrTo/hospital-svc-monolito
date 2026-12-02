import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { SpecialtyStatus } from '../constants/directory.constants'

@Entity('specialties')
@Unique('uq_specialties_tenant_code', ['tenantId', 'code'])
@Index('idx_specialties_tenant', ['tenantId'])
export class Specialty {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ type: 'varchar', length: 40 })
  code: string

  @Column({ type: 'varchar', length: 160 })
  name: string

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: SpecialtyStatus

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
