import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'

/**
 * Regla de copago / cuota moderadora del hospital. Se elige la regla activa y vigente que coincide con la afiliación
 * (régimen, tipo de afiliado, nivel) y el tipo de servicio; null en un criterio = aplica a cualquiera.
 * Entre varias, gana la de menor `priority` y luego la más específica.
 */
@Entity('copay_rules')
export class CopayRule {
  @PrimaryGeneratedColumn('uuid') id: string
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId: string
  @Column({ type: 'varchar', length: 20 }) regime: string
  @Column({ name: 'affiliate_type', type: 'varchar', length: 20, nullable: true }) affiliateType: string | null
  @Column({ name: 'income_level', type: 'varchar', length: 5, nullable: true }) incomeLevel: string | null
  @Column({ name: 'service_type', type: 'varchar', length: 30, nullable: true }) serviceType: string | null
  @Column({ type: 'varchar', length: 20 }) kind: 'cuota_moderadora' | 'copago' | 'exento'
  @Column({ name: 'fixed_amount', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer }) fixedAmount:
    | number
    | null
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: decimalTransformer }) percent: number | null
  @Column({ name: 'max_per_event', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer }) maxPerEvent:
    | number
    | null
  @Column({ type: 'integer', default: 100 }) priority: number
  @Column({ name: 'valid_from', type: 'date' }) validFrom: string
  @Column({ name: 'valid_to', type: 'date', nullable: true }) validTo: string | null
  @Column({ type: 'boolean', default: true }) active: boolean
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date
}
