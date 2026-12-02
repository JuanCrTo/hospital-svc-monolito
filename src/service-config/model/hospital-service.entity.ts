import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { PlatformModule, ServiceStatus, ServiceType } from '../constants/service-config.constants'

/** Servicio habilitado en una sede. El estado, el historial y la inmutabilidad de hospital/sede los gobierna el trigger `hospital_service_guard`. */
@Entity('hospital_services')
export class HospitalService {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  @Column({ name: 'service_type', type: 'varchar', length: 30 })
  serviceType: ServiceType

  @Column({ type: 'varchar', length: 150 })
  name: string

  @Column({ name: 'reps_code', type: 'varchar', length: 20, nullable: true })
  repsCode: string | null

  @Column({ type: 'varchar', length: 10, default: 'active' })
  status: ServiceStatus

  @Column({ name: 'status_reason', type: 'varchar', length: 300, nullable: true })
  statusReason: string | null

  @Column({ type: 'integer', nullable: true })
  capacity: number | null

  @Column({ name: 'requires_authorization', type: 'boolean', default: false })
  requiresAuthorization: boolean

  @Column({ name: 'platform_module', type: 'varchar', length: 30, nullable: true })
  platformModule: PlatformModule | null

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null

  /** Motivo y autor del cambio en curso: el trigger los pasa al historial y los limpia. */
  @Column({ name: 'change_reason', type: 'varchar', length: 300, nullable: true })
  changeReason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
