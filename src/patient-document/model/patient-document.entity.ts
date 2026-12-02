import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { UserEntity } from '../../user/model/user.entity'
import { PatientDocumentCategory, PatientDocumentSource } from '../constants/patient-document.constants'

@Entity('patient_documents')
@Index('idx_patient_documents_patient', ['tenantId', 'patientId', 'createdAt'])
@Index('uq_patient_documents_public_id', ['publicId'], { unique: true })
export class PatientDocument {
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

  /** Encuentro al que pertenece el soporte (consentimiento, incapacidad, epicrisis); null si es del paciente en general. */
  @Column({ name: 'encounter_id', type: 'uuid', nullable: true })
  encounterId: string | null

  /** Factura que respalda (`invoice_support`) o glosada (`claim_response`). */
  @Column({ name: 'invoice_id', type: 'uuid', nullable: true })
  invoiceId: string | null

  /** Glosa respondida con este soporte (`claim_response`). */
  @Column({ name: 'glosa_id', type: 'uuid', nullable: true })
  glosaId: string | null

  /** Autorización de la aseguradora que respalda (`authorization_support`). */
  @Column({ name: 'service_authorization_id', type: 'uuid', nullable: true })
  serviceAuthorizationId: string | null

  @Column({ type: 'varchar', length: 30 })
  category: PatientDocumentCategory

  @Column({ type: 'varchar', length: 200 })
  title: string

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null

  @Column({ type: 'varchar', length: 10 })
  source: PatientDocumentSource

  @Column({ name: 'original_name', type: 'varchar', length: 255 })
  originalName: string

  @Column({ name: 'mime_type', type: 'varchar', length: 120 })
  mimeType: string

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes: number

  @Column({ name: 'checksum_sha256', type: 'char', length: 64 })
  checksumSha256: string

  @Column({ name: 'public_id', type: 'varchar', length: 255 })
  publicId: string

  @Column({ name: 'resource_type', type: 'varchar', length: 20 })
  resourceType: string

  @Column({ type: 'varchar', length: 20 })
  format: string

  @Column({ name: 'uploaded_by', type: 'uuid' })
  uploadedBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'uploaded_by' })
  uploadedByUser: UserEntity

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  /** Borrado lógico: el archivo se conserva para trazabilidad. */
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy: string | null

  /** Motivo cuando el personal anula un documento cargado por error. */
  @Column({ name: 'void_reason', type: 'varchar', length: 500, nullable: true })
  voidReason: string | null
}
