import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { Encounter } from '../../clinical/model/encounter.entity'
import type { ArrivalMode, EmergencyDisposition, EmergencyVisitStatus } from '../constants/emergency.constants'
import { EmergencyTriage } from './emergency-triage.entity'

@Entity('emergency_visits')
@Index('idx_emergency_visits_board', ['tenantId', 'facilityId', 'status', 'triageLevel', 'arrivalAt'], {
  where: `"status" IN ('en_espera_triage','en_espera_atencion','en_atencion','en_observacion')`
})
@Index('uq_emergency_visits_open_patient', ['tenantId', 'facilityId', 'patientId'], {
  unique: true,
  where: `"status" IN ('en_espera_triage','en_espera_atencion','en_atencion','en_observacion')`
})
@Index('idx_emergency_visits_arrival', ['tenantId', 'facilityId', 'arrivalAt'])
@Index('idx_emergency_visits_patient', ['patientId', 'arrivalAt'])
export class EmergencyVisit {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'tenant_id' }) tenant: Tenant
  @Column({ name: 'facility_id', type: 'uuid' }) facilityId: string
  @ManyToOne(() => Facility, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'facility_id' }) facility: Facility
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string
  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'patient_id' }) patient: PatientEntity
  @Column({ name: 'encounter_id', type: 'uuid', nullable: true }) encounterId: string | null
  @ManyToOne(() => Encounter, { nullable: true, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'encounter_id' }) encounter: Encounter | null
  @Column({ type: 'varchar', length: 30, default: 'en_espera_triage' }) status: EmergencyVisitStatus
  @Column({ name: 'arrival_at', type: 'timestamptz' }) arrivalAt: Date
  @Column({ name: 'arrival_mode', type: 'varchar', length: 20 }) arrivalMode: ArrivalMode
  @Column({ name: 'chief_complaint', type: 'varchar', length: 1000 }) chiefComplaint: string
  @Column({ name: 'companion_name', type: 'varchar', length: 200, nullable: true }) companionName: string | null
  @Column({ name: 'companion_relationship', type: 'varchar', length: 60, nullable: true }) companionRelationship: string | null
  @Column({ name: 'companion_phone', type: 'varchar', length: 30, nullable: true }) companionPhone: string | null
  @Column({ name: 'triage_level', type: 'smallint', nullable: true }) triageLevel: number | null
  @Column({ name: 'first_triaged_at', type: 'timestamptz', nullable: true }) firstTriagedAt: Date | null
  @Column({ name: 'last_triaged_at', type: 'timestamptz', nullable: true }) lastTriagedAt: Date | null
  @Column({ name: 'attention_started_at', type: 'timestamptz', nullable: true }) attentionStartedAt: Date | null
  @Column({ name: 'attention_triage_level', type: 'smallint', nullable: true }) attentionTriageLevel: number | null
  @Column({ name: 'attention_wait_minutes', type: 'integer', nullable: true }) attentionWaitMinutes: number | null
  @Column({ name: 'attention_within_target', type: 'boolean', nullable: true }) attentionWithinTarget: boolean | null
  @Column({ name: 'attending_user_id', type: 'uuid', nullable: true }) attendingUserId: string | null
  @Column({ type: 'varchar', length: 30, nullable: true }) disposition: EmergencyDisposition | null
  @Column({ name: 'disposition_at', type: 'timestamptz', nullable: true }) dispositionAt: Date | null
  @Column({ name: 'disposition_notes', type: 'varchar', length: 2000, nullable: true }) dispositionNotes: string | null
  @Column({ name: 'disposition_by', type: 'uuid', nullable: true }) dispositionBy: string | null
  /** Admisión creada para el paciente cuando la disposición es "hospitalizacion" (FK + CHECK en BD). */
  @Column({ name: 'admission_id', type: 'uuid', nullable: true }) admissionId: string | null
  @Column({ name: 'observation_started_at', type: 'timestamptz', nullable: true }) observationStartedAt: Date | null
  @Column({ name: 'cancel_reason', type: 'varchar', length: 500, nullable: true }) cancelReason: string | null
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date
  @OneToMany(() => EmergencyTriage, triage => triage.visit) triages: EmergencyTriage[]
}
