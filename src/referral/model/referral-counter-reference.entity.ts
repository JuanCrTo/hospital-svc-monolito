import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Referral } from './referral.entity'

/** Contrarreferencia: respuesta del destino que cierra el ciclo de la remisión. */
@Entity('referral_counter_references')
export class ReferralCounterReference {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'referral_id', type: 'uuid', unique: true })
  referralId: string

  @OneToOne(() => Referral, referral => referral.counterReference, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'referral_id' })
  referral: Referral

  @Column({ type: 'text' })
  findings: string

  /** Conducta seguida por el destino. */
  @Column({ type: 'text' })
  conduct: string

  @Column({ type: 'text', nullable: true })
  recommendations: string | null

  @Column({ name: 'responded_at', type: 'timestamptz' })
  respondedAt: Date

  /** Profesional que responde (texto libre: puede ser de otra IPS). */
  @Column({ name: 'professional_name', type: 'varchar', length: 200 })
  professionalName: string

  @Column({ name: 'professional_registration', type: 'varchar', length: 40, nullable: true })
  professionalRegistration: string | null

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'recorded_by' })
  recordedByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
