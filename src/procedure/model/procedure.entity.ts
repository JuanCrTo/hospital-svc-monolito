import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import { PatientDocument } from '../../patient-document/model/patient-document.entity'
import { ProcedureAnesthesiaType, ProcedureLaterality, ProcedurePriority, ProcedureStatus, ProcedureType } from '../constants/procedure.constants'
import { ProcedureAddendum } from './procedure-addendum.entity'

@Entity('procedures')
@Index('idx_procedures_tenant_facility_status', ['tenantId', 'facilityId', 'status'])
@Index('idx_procedures_patient_requested', ['patientId', 'requestedAt'])
@Index('idx_procedures_facility_scheduled', ['facilityId', 'scheduledAt'])
export class Procedure {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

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

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'requested_by' })
  requestedByUser: UserEntity

  // ── Solicitud ──
  @Column({ name: 'cups_code', type: 'varchar', length: 20 })
  cupsCode: string

  @Column({ type: 'varchar', length: 255 })
  name: string

  @Column({ name: 'procedure_type', type: 'varchar', length: 30 })
  procedureType: ProcedureType

  @Column({ type: 'varchar', length: 15, default: 'no_aplica' })
  laterality: ProcedureLaterality

  @Column({ name: 'anatomic_site', type: 'varchar', length: 200, nullable: true })
  anatomicSite: string | null

  @Column({ type: 'varchar', length: 15, default: 'rutinaria' })
  priority: ProcedurePriority

  @Column({ type: 'text' })
  indication: string

  @Column({ name: 'diagnosis_code', type: 'varchar', length: 10, nullable: true })
  diagnosisCode: string | null

  @Column({ name: 'diagnosis_description', type: 'varchar', length: 255, nullable: true })
  diagnosisDescription: string | null

  @Column({ name: 'requires_consent', type: 'boolean', default: true })
  requiresConsent: boolean

  @Column({ type: 'varchar', length: 15, default: 'solicitado' })
  status: ProcedureStatus

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt: Date

  // ── Programación ──
  @Column({ name: 'scheduled_at', type: 'timestamptz', nullable: true })
  scheduledAt: Date | null

  @Column({ type: 'varchar', length: 120, nullable: true })
  location: string | null

  @Column({ name: 'responsible_professional_id', type: 'uuid', nullable: true })
  responsibleProfessionalId: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'responsible_professional_id' })
  responsibleProfessional: UserEntity | null

  @Column({ name: 'scheduled_by', type: 'uuid', nullable: true })
  scheduledBy: string | null

  // ── Consentimiento informado ──
  @Column({ name: 'consent_signed', type: 'boolean', default: false })
  consentSigned: boolean

  @Column({ name: 'consent_signed_by', type: 'varchar', length: 200, nullable: true })
  consentSignedBy: string | null

  @Column({ name: 'consent_signer_relationship', type: 'varchar', length: 60, nullable: true })
  consentSignerRelationship: string | null

  @Column({ name: 'consent_signed_at', type: 'timestamptz', nullable: true })
  consentSignedAt: Date | null

  @Column({ name: 'consent_document_id', type: 'uuid', nullable: true })
  consentDocumentId: string | null

  @ManyToOne(() => PatientDocument, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'consent_document_id' })
  consentDocument: PatientDocument | null

  @Column({ name: 'consent_recorded_by', type: 'uuid', nullable: true })
  consentRecordedBy: string | null

  // ── Realización (informe) ──
  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null

  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt: Date | null

  @Column({ name: 'performed_by', type: 'uuid', nullable: true })
  performedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'performed_by' })
  performedByUser: UserEntity | null

  @Column({ type: 'varchar', length: 500, nullable: true })
  assistants: string | null

  @Column({ name: 'anesthesia_type', type: 'varchar', length: 15, nullable: true })
  anesthesiaType: ProcedureAnesthesiaType | null

  @Column({ type: 'text', nullable: true })
  technique: string | null

  @Column({ type: 'text', nullable: true })
  findings: string | null

  @Column({ type: 'text', nullable: true })
  complications: string | null

  @Column({ name: 'pathology_samples_sent', type: 'boolean', nullable: true })
  pathologySamplesSent: boolean | null

  // ── Suspensión / cancelación ──
  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt: Date | null

  @Column({ name: 'suspension_reason', type: 'varchar', length: 500, nullable: true })
  suspensionReason: string | null

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy: string | null

  @Column({ name: 'cancel_reason', type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  /** Control optimista: cada cambio escribe con WHERE version = la leída (trigger procedure_guard exige +1). */
  @Column({ type: 'integer', default: 1 })
  version: number

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date

  @OneToMany(() => ProcedureAddendum, addendum => addendum.procedure)
  addenda: ProcedureAddendum[]
}
