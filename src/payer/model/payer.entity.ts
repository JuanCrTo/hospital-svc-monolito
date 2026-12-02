import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { PayerRegime, PayerStatus, PayerType } from '../constants/payer.constants'

/**
 * Pagador / entidad responsable de pago (EPS, prepagada, aseguradora SOAT, ARL...).
 * Contrato compartido: convenios, cartera y auditoría de cuentas referencian esta tabla (`payers`).
 */
@Entity('payers')
@Unique('uq_payers_tenant_code', ['tenantId', 'code'])
@Index('idx_payers_tenant_status', ['tenantId', 'status'])
export class Payer {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  /** Código de la entidad (p. ej. código EPS de la Supersalud) o interno. */
  @Column({ type: 'varchar', length: 20 })
  code: string

  @Column({ type: 'varchar', length: 20 })
  nit: string

  @Column({ type: 'varchar', length: 200 })
  name: string

  @Column({ type: 'varchar', length: 30 })
  type: PayerType

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: PayerStatus

  /** Dígito de verificación DIAN del NIT. */
  @Column({ name: 'verification_digit', type: 'varchar', length: 1, nullable: true })
  verificationDigit: string | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  regime: PayerRegime | null

  /** Código de habilitación / código ante la Supersalud. */
  @Column({ name: 'habilitation_code', type: 'varchar', length: 30, nullable: true })
  habilitationCode: string | null

  @Column({ type: 'varchar', length: 200, nullable: true })
  address: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone: string | null

  /** Correo de radicación de facturas. */
  @Column({ name: 'filing_email', type: 'varchar', length: 160, nullable: true })
  filingEmail: string | null

  @Column({ name: 'website_url', type: 'varchar', length: 250, nullable: true })
  websiteUrl: string | null

  /** Días de plazo de pago por defecto (convenios pueden sobrescribirlo). */
  @Column({ name: 'payment_term_days', type: 'int', default: 30 })
  paymentTermDays: number

  @Column({ type: 'text', nullable: true })
  notes: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
