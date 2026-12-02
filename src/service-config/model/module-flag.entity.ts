import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { PlatformModule } from '../constants/service-config.constants'

/** Bandera de módulo: facility_id NULL = todo el hospital. Sin fila, el módulo está activo. */
@Entity('module_flags')
export class ModuleFlag {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'facility_id', type: 'uuid', nullable: true })
  facilityId: string | null

  @Column({ type: 'varchar', length: 30 })
  module: PlatformModule

  @Column({ type: 'boolean' })
  enabled: boolean

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
