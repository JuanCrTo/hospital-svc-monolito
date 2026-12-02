import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import { Specialty } from '../../directory/model/specialty.entity'
import { ReferralPriority, ReferralStatus, ReferralType } from '../constants/referral.constants'
import { ReferralCounterReference } from './referral-counter-reference.entity'

/** Remisión (referencia) de un paciente originada en un encuentro clínico. */
@Entity('referrals')
@Unique('uq_referrals_tenant_number', ['tenantId', 'number'])
@Index('idx_referrals_patient', ['tenantId', 'patientId', 'createdAt'])
@Index('idx_referrals_status', ['tenantId', 'status', 'priority'])
@Index('idx_referrals_encounter', ['encounterId'])
export class Referral {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  /** Sede de origen. */
  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  @ManyToOne(() => Facility, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'facility_id' })
  facility: Facility

  @Column({ name: 'encounter_id', type: 'uuid' })
  encounterId: string

  @ManyToOne(() => Encounter, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'encounter_id' })
  encounter: Encounter

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  @Column({ type: 'varchar', length: 30 })
  number: string

  @Column({ type: 'varchar', length: 10 })
  type: ReferralType

  @Column({ type: 'varchar', length: 15, default: 'rutinaria' })
  priority: ReferralPriority

  @Column({ type: 'varchar', length: 15, default: 'borrador' })
  status: ReferralStatus

  @Column({ type: 'varchar', length: 1000 })
  reason: string

  @Column({ name: 'clinical_summary', type: 'text' })
  clinicalSummary: string

  /** Diagnóstico principal CIE-10. */
  @Column({ name: 'diagnosis_code', type: 'varchar', length: 10 })
  diagnosisCode: string

  @Column({ name: 'diagnosis_description', type: 'varchar', length: 255, nullable: true })
  diagnosisDescription: string | null

  @Column({ name: 'requested_service', type: 'varchar', length: 200 })
  requestedService: string

  // Destino interno
  @Column({ name: 'target_specialty_id', type: 'uuid', nullable: true })
  targetSpecialtyId: string | null

  @ManyToOne(() => Specialty, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'target_specialty_id' })
  targetSpecialty: Specialty | null

  @Column({ name: 'target_facility_id', type: 'uuid', nullable: true })
  targetFacilityId: string | null

  @ManyToOne(() => Facility, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'target_facility_id' })
  targetFacility: Facility | null

  // Destino externo
  @Column({ name: 'external_institution_name', type: 'varchar', length: 200, nullable: true })
  externalInstitutionName: string | null

  /** Código de habilitación REPS de la IPS destino. */
  @Column({ name: 'external_reps_code', type: 'varchar', length: 20, nullable: true })
  externalRepsCode: string | null

  @Column({ name: 'external_city', type: 'varchar', length: 120, nullable: true })
  externalCity: string | null

  @Column({ name: 'referred_by', type: 'uuid' })
  referredBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'referred_by' })
  referredByUser: UserEntity

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt: Date | null

  @Column({ name: 'rejected_at', type: 'timestamptz', nullable: true })
  rejectedAt: Date | null

  /** Quien acepta o rechaza (en remisiones externas, quien registra la respuesta). */
  @Column({ name: 'decided_by', type: 'uuid', nullable: true })
  decidedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'decided_by' })
  decidedByUser: UserEntity | null

  @Column({ name: 'decision_notes', type: 'varchar', length: 1000, nullable: true })
  decisionNotes: string | null

  @Column({ name: 'rejection_reason', type: 'varchar', length: 1000, nullable: true })
  rejectionReason: string | null

  @Column({ name: 'attended_at', type: 'timestamptz', nullable: true })
  attendedAt: Date | null

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null

  @Column({ name: 'cancellation_reason', type: 'varchar', length: 1000, nullable: true })
  cancellationReason: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToOne(() => ReferralCounterReference, counter => counter.referral)
  counterReference: ReferralCounterReference | null
}
