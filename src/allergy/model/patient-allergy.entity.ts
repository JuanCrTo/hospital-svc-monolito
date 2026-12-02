import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import { Medication } from '../../pharmacy/model/medication.entity'
import {
  AllergyCategory,
  AllergyClinicalStatus,
  AllergyCriticality,
  AllergyReactionSeverity,
  AllergyType,
  AllergyVerificationStatus
} from '../constants/allergy.constants'

/** Alergia o intolerancia del paciente (inspirado en FHIR AllergyIntolerance). */
@Entity('patient_allergies')
@Index('idx_patient_allergies_patient', ['tenantId', 'patientId', 'clinicalStatus'])
@Index('idx_patient_allergies_medication', ['tenantId', 'medicationId'])
@Index('uq_patient_allergies_active_nka', ['patientId'], {
  unique: true,
  where: `"no_known_allergies" = true AND "clinical_status" = 'active' AND "verification_status" <> 'entered-in-error'`
})
export class PatientAllergy {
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

  @Column({ name: 'medication_id', type: 'uuid', nullable: true })
  medicationId: string | null

  @ManyToOne(() => Medication, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'medication_id' })
  medication: Medication | null

  /** Registro explícito de "Sin alergias conocidas" (NKA). */
  @Column({ name: 'no_known_allergies', type: 'boolean', default: false })
  noKnownAllergies: boolean

  @Column({ type: 'varchar', length: 20 })
  type: AllergyType

  @Column({ type: 'varchar', length: 20 })
  category: AllergyCategory

  @Column({ type: 'varchar', length: 255 })
  substance: string

  @Column({ type: 'varchar', length: 20, default: 'unable-to-assess' })
  criticality: AllergyCriticality

  @Column({ name: 'reaction_severity', type: 'varchar', length: 20, nullable: true })
  reactionSeverity: AllergyReactionSeverity | null

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  manifestations: string[]

  @Column({ name: 'clinical_status', type: 'varchar', length: 20, default: 'active' })
  clinicalStatus: AllergyClinicalStatus

  @Column({ name: 'verification_status', type: 'varchar', length: 20, default: 'unconfirmed' })
  verificationStatus: AllergyVerificationStatus

  @Column({ name: 'onset_date', type: 'date', nullable: true })
  onsetDate: string | null

  @Column({ type: 'varchar', length: 2000, nullable: true })
  notes: string | null

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'recorded_by' })
  recorder: UserEntity

  @Column({ name: 'recorded_at', type: 'timestamptz', default: () => 'now()' })
  recordedAt: Date

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null

  @Column({ name: 'error_reason', type: 'varchar', length: 500, nullable: true })
  errorReason: string | null

  @Column({ name: 'entered_in_error_at', type: 'timestamptz', nullable: true })
  enteredInErrorAt: Date | null

  @Column({ name: 'entered_in_error_by', type: 'uuid', nullable: true })
  enteredInErrorBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
