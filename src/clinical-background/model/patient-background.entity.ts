import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import { BackgroundRelationship, BackgroundStatus, BackgroundType, ToxicSubstance } from '../constants/clinical-background.constants'
import { ObstetricData } from '../interfaces/clinical-background.interface'

/** Antecedente clínico del paciente. Nunca se borra: se anula con motivo. */
@Entity('patient_backgrounds')
@Index('idx_patient_backgrounds_patient', ['tenantId', 'patientId', 'type'])
@Index('idx_patient_backgrounds_encounter', ['encounterId'])
export class PatientBackground {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  @Column({ name: 'encounter_id', type: 'uuid', nullable: true })
  encounterId: string | null

  @ManyToOne(() => Encounter, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'encounter_id' })
  encounter: Encounter | null

  @Column({ type: 'varchar', length: 30 })
  type: BackgroundType

  @Column({ type: 'varchar', length: 2000 })
  description: string

  @Column({ name: 'cie10_code', type: 'varchar', length: 10, nullable: true })
  cie10Code: string | null

  @Column({ name: 'onset_date', type: 'date', nullable: true })
  onsetDate: string | null

  @Column({ name: 'onset_age', type: 'smallint', nullable: true })
  onsetAge: number | null

  @Column({ type: 'varchar', length: 20, default: 'activo' })
  status: BackgroundStatus

  @Column({ type: 'varchar', length: 30, nullable: true })
  relationship: BackgroundRelationship | null

  @Column({ type: 'varchar', length: 30, nullable: true })
  substance: ToxicSubstance | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  frequency: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  quantity: string | null

  @Column({ name: 'obstetric_data', type: 'jsonb', nullable: true })
  obstetricData: ObstetricData | null

  @Column({ type: 'varchar', length: 2000, nullable: true })
  notes: string | null

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'recorded_by' })
  recordedByUser: UserEntity

  @Column({ name: 'voided_at', type: 'timestamptz', nullable: true })
  voidedAt: Date | null

  @Column({ name: 'voided_by', type: 'uuid', nullable: true })
  voidedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voided_by' })
  voidedByUser: UserEntity | null

  @Column({ name: 'void_reason', type: 'varchar', length: 500, nullable: true })
  voidReason: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  /** Versión optimista: avanza de 1 en 1 en cada cambio (trigger background_guard). */
  @Column({ type: 'integer', default: 1 })
  version: number

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null
}
