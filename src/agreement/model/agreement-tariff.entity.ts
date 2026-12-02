import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { TariffCodeSystem, TariffServiceType } from '../constants/agreement.constants'
import { Agreement } from './agreement.entity'

/** Tarifa pactada por servicio: valor fijo o porcentaje sobre el manual base. */
@Entity('agreement_tariffs')
@Unique('uq_agreement_tariffs_service', ['agreementId', 'serviceCode'])
@Index('idx_agreement_tariffs_code', ['tenantId', 'serviceCode'])
export class AgreementTariff {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'agreement_id', type: 'uuid' })
  agreementId: string

  @ManyToOne(() => Agreement, agreement => agreement.tariffs, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agreement_id' })
  agreement: Agreement

  @Column({ name: 'service_code', type: 'varchar', length: 40 })
  serviceCode: string

  @Column({ name: 'code_system', type: 'varchar', length: 10 })
  codeSystem: TariffCodeSystem

  @Column({ type: 'varchar', length: 300 })
  description: string

  @Column({ name: 'service_type', type: 'varchar', length: 20 })
  serviceType: TariffServiceType

  /** Valor fijo pactado (excluyente con manualPercent). */
  @Column({ name: 'agreed_value', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  agreedValue: number | null

  /** Porcentaje del valor del manual base (p. ej. 90 = 90 % del manual). */
  @Column({ name: 'manual_percent', type: 'numeric', precision: 7, scale: 2, nullable: true, transformer: decimalTransformer })
  manualPercent: number | null

  @Column({ name: 'requires_authorization', type: 'boolean', default: false })
  requiresAuthorization: boolean

  @Column({ name: 'max_quantity', type: 'integer', nullable: true })
  maxQuantity: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
