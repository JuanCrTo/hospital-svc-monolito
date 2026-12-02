import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { LabRangeSex } from '../constants/lab.constants'
import { LabAnalyte } from './lab-analyte.entity'

const numeric = { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) }

/** Rango de referencia (opcionalmente por sexo/edad) con límites críticos. */
@Entity('lab_reference_ranges')
export class LabReferenceRange {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'analyte_id', type: 'uuid' })
  analyteId: string

  @ManyToOne(() => LabAnalyte, analyte => analyte.ranges, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'analyte_id' })
  analyte: LabAnalyte

  @Column({ type: 'char', length: 1, nullable: true })
  sex: LabRangeSex | null

  @Column({ name: 'age_min_years', type: 'integer', nullable: true })
  ageMinYears: number | null

  @Column({ name: 'age_max_years', type: 'integer', nullable: true })
  ageMaxYears: number | null

  @Column({ name: 'min_value', type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: numeric })
  minValue: number | null

  @Column({ name: 'max_value', type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: numeric })
  maxValue: number | null

  @Column({ name: 'critical_low', type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: numeric })
  criticalLow: number | null

  @Column({ name: 'critical_high', type: 'numeric', precision: 14, scale: 4, nullable: true, transformer: numeric })
  criticalHigh: number | null
}
