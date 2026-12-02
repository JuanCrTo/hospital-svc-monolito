import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../../tenant/model/tenant.entity'

/** Consecutivos por tenant/ámbito/periodo (facturas, radicados PQRS, autorizaciones). */
@Entity('tenant_sequences')
export class TenantSequence {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @PrimaryColumn({ type: 'varchar', length: 40 })
  scope: string

  @PrimaryColumn({ type: 'varchar', length: 10 })
  period: string

  @Column({ name: 'last_value', type: 'integer', default: 0 })
  lastValue: number

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
