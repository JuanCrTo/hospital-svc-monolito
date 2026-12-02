import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn
} from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { ProviderProfileStatus } from '../constants/directory.constants'
import { Specialty } from './specialty.entity'

/** Perfil público del profesional de salud (médico, odontólogo, psicólogo, etc.). */
@Entity('provider_profiles')
@Unique('uq_provider_profiles_tenant_user', ['tenantId', 'userId'])
@Index('idx_provider_profiles_tenant_status', ['tenantId', 'status'])
export class ProviderProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity

  @Column({ name: 'display_name', type: 'varchar', length: 200 })
  displayName: string

  @Column({ name: 'professional_title', type: 'varchar', length: 120 })
  professionalTitle: string

  @Column({ name: 'license_number', type: 'varchar', length: 60, nullable: true })
  licenseNumber: string | null

  @Column({ type: 'varchar', length: 2000, nullable: true })
  bio: string | null

  @Column({ name: 'years_of_experience', type: 'smallint', nullable: true })
  yearsOfExperience: number | null

  @Column({ type: 'varchar', length: 200, nullable: true })
  languages: string | null

  @Column({ name: 'photo_url', type: 'varchar', length: 500, nullable: true })
  photoUrl: string | null

  @Column({ name: 'accepts_online_booking', type: 'boolean', default: true })
  acceptsOnlineBooking: boolean

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: ProviderProfileStatus

  @ManyToMany(() => Specialty)
  @JoinTable({
    name: 'provider_specialties',
    joinColumn: { name: 'provider_profile_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'specialty_id', referencedColumnName: 'id' }
  })
  specialties: Specialty[]

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
