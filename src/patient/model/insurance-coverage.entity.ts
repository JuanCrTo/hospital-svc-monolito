import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PatientEntity } from './patient.entity'
import { Payer } from '../../payer/model/payer.entity'

@Entity('insurance_coverages')
@Unique('uq_insurance_coverages_tenant_provider_policy', ['tenantId', 'providerName', 'policyNumber'])
@Index('idx_insurance_coverages_patient', ['patientId'])
@Index('idx_insurance_coverages_tenant', ['tenantId'])
export class InsuranceCoverage {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string

  @ManyToOne(() => PatientEntity, patient => patient.insuranceCoverages, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity

  /** Pagador (EPS/aseguradora) normalizado; nullable mientras se migra desde provider_name. */
  @Column({ name: 'payer_id', type: 'uuid', nullable: true })
  payerId: string | null

  @ManyToOne(() => Payer, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payer_id' })
  payer: Payer | null

  @Column({ name: 'provider_name', type: 'varchar', length: 160 })
  providerName: string

  @Column({ name: 'policy_number', type: 'varchar', length: 80 })
  policyNumber: string

  @Column({ name: 'plan_name', type: 'varchar', length: 120, nullable: true })
  planName: string | null

  @Column({ name: 'valid_from', type: 'date' })
  validFrom: string

  @Column({ name: 'valid_to', type: 'date', nullable: true })
  validTo: string | null

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean

  /** Afiliación (base de copagos y cuotas moderadoras). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  regime: 'contributivo' | 'subsidiado' | 'especial' | 'voluntario' | null

  @Column({ name: 'affiliate_type', type: 'varchar', length: 20, nullable: true })
  affiliateType: 'cotizante' | 'beneficiario' | 'adicional' | null

  @Column({ name: 'income_level', type: 'varchar', length: 5, nullable: true })
  incomeLevel: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
