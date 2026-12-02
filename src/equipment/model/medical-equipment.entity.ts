import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { EquipmentCategory, EquipmentRiskClass, EquipmentStatus } from '../constants/equipment.constants'

/** Hoja de vida del equipo médico. El estado, el código y el historial los gobierna el trigger `medical_equipment_guard` de la BD. */
@Entity('medical_equipment')
@Unique('uq_medical_equipment_code', ['tenantId', 'code'])
@Index('idx_medical_equipment_facility_status', ['tenantId', 'facilityId', 'status'])
export class MedicalEquipment {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'facility_id', type: 'uuid' })
  facilityId: string

  /** Lo asigna la BD (EQ-000001 por hospital); lo que se envíe al insertar se ignora. */
  @Column({ type: 'varchar', length: 20, default: '' })
  code: string

  @Column({ type: 'varchar', length: 200 })
  name: string

  @Column({ type: 'varchar', length: 100 })
  brand: string

  @Column({ type: 'varchar', length: 100 })
  model: string

  @Column({ name: 'serial_number', type: 'varchar', length: 100 })
  serialNumber: string

  @Column({ type: 'varchar', length: 30 })
  category: EquipmentCategory

  @Column({ name: 'risk_class', type: 'varchar', length: 5 })
  riskClass: EquipmentRiskClass

  @Column({ name: 'room_id', type: 'uuid', nullable: true })
  roomId: string | null

  @Column({ name: 'location_notes', type: 'varchar', length: 200, nullable: true })
  locationNotes: string | null

  @Column({ name: 'acquisition_date', type: 'date' })
  acquisitionDate: string

  @Column({ name: 'warranty_until', type: 'date', nullable: true })
  warrantyUntil: string | null

  @Column({ name: 'useful_life_months', type: 'smallint' })
  usefulLifeMonths: number

  @Column({ name: 'acquisition_cost', type: 'numeric', precision: 14, scale: 2 })
  acquisitionCost: string

  @Column({ name: 'residual_value', type: 'numeric', precision: 14, scale: 2, default: 0 })
  residualValue: string

  @Column({ name: 'supplier_id', type: 'uuid', nullable: true })
  supplierId: string | null

  @Column({ name: 'supplier_name', type: 'varchar', length: 200, nullable: true })
  supplierName: string | null

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes: string | null

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: EquipmentStatus

  @Column({ name: 'status_reason', type: 'varchar', length: 300, nullable: true })
  statusReason: string | null

  @Column({ name: 'status_changed_at', type: 'timestamptz', default: () => 'now()' })
  statusChangedAt: Date

  /** Motivo y autor del cambio en curso: el trigger los pasa al historial y los limpia. */
  @Column({ name: 'change_reason', type: 'varchar', length: 300, nullable: true })
  changeReason: string | null

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
