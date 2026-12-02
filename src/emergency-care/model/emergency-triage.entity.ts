import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { EmergencyVisit } from './emergency-visit.entity'

/** Historial de clasificaciones (solo inserción: el re-triage agrega una fila). */
@Entity('emergency_triages')
@Index('idx_emergency_triages_visit', ['visitId', 'classifiedAt'])
export class EmergencyTriage {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'tenant_id' }) tenant: Tenant
  @Column({ name: 'visit_id', type: 'uuid' }) visitId: string
  @ManyToOne(() => EmergencyVisit, visit => visit.triages, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit: EmergencyVisit
  @Column({ type: 'smallint' }) level: number
  @Column({ type: 'smallint', nullable: true }) systolic: number | null
  @Column({ type: 'smallint', nullable: true }) diastolic: number | null
  @Column({ name: 'heart_rate', type: 'smallint', nullable: true }) heartRate: number | null
  @Column({ name: 'respiratory_rate', type: 'smallint', nullable: true }) respiratoryRate: number | null
  @Column({
    type: 'numeric',
    precision: 4,
    scale: 1,
    nullable: true,
    transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) }
  })
  temperature: number | null
  @Column({ name: 'oxygen_saturation', type: 'smallint', nullable: true }) oxygenSaturation: number | null
  @Column({ type: 'smallint', nullable: true }) glasgow: number | null
  @Column({ name: 'pain_score', type: 'smallint', nullable: true }) painScore: number | null
  @Column({ type: 'varchar', length: 2000, nullable: true }) notes: string | null
  @Column({ name: 'classified_by', type: 'uuid' }) classifiedBy: string
  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'classified_by' }) classifiedByUser: UserEntity
  @Column({ name: 'classified_at', type: 'timestamptz' }) classifiedAt: Date
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date
}
