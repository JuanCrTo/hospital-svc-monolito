import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from '../../patient/model/patient.entity'
import { EmergencyContactRelationship } from '../constants/contact.constants'

/** Acudiente / contacto de emergencia del paciente. */
@Entity('patient_emergency_contacts')
@Index('idx_patient_emergency_contacts_patient', ['tenantId', 'patientId'])
@Index('uq_patient_emergency_contacts_primary', ['patientId'], { unique: true, where: '"is_primary" = true' })
export class PatientEmergencyContact {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  @Column({ name: 'full_name', type: 'varchar', length: 200 })
  fullName: string

  @Column({ type: 'varchar', length: 30 })
  relationship: EmergencyContactRelationship

  @Column({ type: 'varchar', length: 40 })
  phone: string

  @Column({ name: 'alternate_phone', type: 'varchar', length: 40, nullable: true })
  alternatePhone: string | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email: string | null

  @Column({ name: 'is_primary', type: 'boolean', default: false })
  isPrimary: boolean

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
