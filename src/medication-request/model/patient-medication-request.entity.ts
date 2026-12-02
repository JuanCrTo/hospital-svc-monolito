import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { PatientEntity } from '../../patient/model/patient.entity'
import { Prescription } from '../../pharmacy/model/prescription.entity'
import { MedicationRequestStatus, MedicationRequestType } from '../constants/medication-request.constants'

/** Solicitud del paciente (portal) de renovación o entrega de una fórmula suya. Ver migración 20261122100000. */
@Entity('patient_medication_requests')
export class PatientMedicationRequest {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @Column({ name: 'facility_id', type: 'uuid' }) facilityId: string
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string
  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'patient_id' }) patient: PatientEntity
  @Column({ name: 'prescription_id', type: 'uuid' }) prescriptionId: string
  @ManyToOne(() => Prescription, { nullable: false, onDelete: 'RESTRICT' }) @JoinColumn({ name: 'prescription_id' }) prescription: Prescription
  @Column({ type: 'varchar', length: 10 }) type: MedicationRequestType
  @Column({ type: 'varchar', length: 10, default: 'pending' }) status: MedicationRequestStatus
  @Column({ name: 'patient_note', type: 'varchar', length: 500, nullable: true }) patientNote: string | null
  @Column({ name: 'requested_by', type: 'uuid' }) requestedBy: string
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date
  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true }) resolvedAt: Date | null
  @Column({ name: 'resolved_by', type: 'uuid', nullable: true }) resolvedBy: string | null
  @Column({ name: 'resolution_reason', type: 'varchar', length: 500, nullable: true }) resolutionReason: string | null
}
