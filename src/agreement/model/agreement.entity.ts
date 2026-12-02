import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn
} from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { Facility } from '../../facility/model/facility.entity'
import { Payer } from '../../payer/model/payer.entity'
import { UserEntity } from '../../user/model/user.entity'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { AgreementModality, AgreementRegime, AgreementStatus, TariffManual } from '../constants/agreement.constants'
import { AgreementTariff } from './agreement-tariff.entity'

/** Convenio (contrato) con un pagador. */
@Entity('agreements')
@Unique('uq_agreements_tenant_code', ['tenantId', 'code'])
@Index('idx_agreements_payer', ['tenantId', 'payerId', 'status'])
@Index('idx_agreements_validity', ['tenantId', 'status', 'validTo'])
export class Agreement {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ type: 'varchar', length: 40 })
  code: string

  @Column({ type: 'varchar', length: 200 })
  name: string

  @Column({ name: 'payer_id', type: 'uuid' })
  payerId: string

  @ManyToOne(() => Payer, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payer_id' })
  payer: Payer

  @Column({ type: 'varchar', length: 20 })
  modality: AgreementModality

  @Column({ type: 'varchar', length: 20 })
  regime: AgreementRegime

  @Column({ name: 'valid_from', type: 'date' })
  validFrom: string

  @Column({ name: 'valid_to', type: 'date' })
  validTo: string

  @Column({ name: 'base_manual', type: 'varchar', length: 20 })
  baseManual: TariffManual

  /** Ajuste porcentual sobre el manual base (+/-). */
  @Column({ name: 'manual_adjustment_percent', type: 'numeric', precision: 7, scale: 2, default: 0, transformer: decimalTransformer })
  manualAdjustmentPercent: number

  /** Valor / techo del contrato. */
  @Column({ name: 'ceiling_value', type: 'numeric', precision: 16, scale: 2, nullable: true, transformer: decimalTransformer })
  ceilingValue: number | null

  @Column({ name: 'assigned_population', type: 'integer', nullable: true })
  assignedPopulation: number | null

  /** Valor UPC / per cápita mensual (capitación). */
  @Column({ name: 'capitation_value', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  capitationValue: number | null

  @Column({ name: 'payment_term_days', type: 'integer', default: 30 })
  paymentTermDays: number

  @Column({ name: 'requires_prior_authorization', type: 'boolean', default: false })
  requiresPriorAuthorization: boolean

  @Column({ type: 'varchar', length: 20, default: 'borrador' })
  status: AgreementStatus

  @Column({ name: 'support_document', type: 'varchar', length: 500, nullable: true })
  supportDocument: string | null

  @Column({ type: 'varchar', length: 4000, nullable: true })
  notes: string | null

  @Column({ name: 'status_reason', type: 'varchar', length: 500, nullable: true })
  statusReason: string | null

  @Column({ name: 'status_changed_at', type: 'timestamptz', nullable: true })
  statusChangedAt: Date | null

  /** Sedes donde aplica; vacío = todas. */
  @ManyToMany(() => Facility)
  @JoinTable({
    name: 'agreement_facilities',
    joinColumn: { name: 'agreement_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'facility_id', referencedColumnName: 'id' }
  })
  facilities: Facility[]

  @OneToMany(() => AgreementTariff, tariff => tariff.agreement)
  tariffs: AgreementTariff[]

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  creator: UserEntity

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'updated_by' })
  updater: UserEntity | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
