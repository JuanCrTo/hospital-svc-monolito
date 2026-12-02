import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/** Franja de atención de un servicio por día de la semana (0 = domingo); las franjas del mismo día no se solapan (EXCLUDE gist). */
@Entity('hospital_service_schedules')
@Index('idx_hospital_service_schedules_service', ['serviceId'])
export class HospitalServiceSchedule {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'service_id', type: 'uuid' })
  serviceId: string

  @Column({ type: 'smallint' })
  weekday: number

  @Column({ name: 'opens_at', type: 'time' })
  opensAt: string

  @Column({ name: 'closes_at', type: 'time' })
  closesAt: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
