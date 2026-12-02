import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsNumberString, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator'
import {
  CERTIFICATION_KINDS,
  CertificationKind,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_RISK_CLASSES,
  EQUIPMENT_SETTABLE_STATUSES,
  EQUIPMENT_STATUSES,
  EquipmentCategory,
  EquipmentRiskClass,
  EquipmentStatus,
  MAX_ALERT_DAYS,
  MAX_PAGE_SIZE
} from '../../constants/equipment.constants'

const MONEY = /^\d{1,12}(\.\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export class CreateEquipmentRequestDto {
  @ApiProperty({ example: 'Monitor de signos vitales' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string

  @ApiProperty({ example: 'Mindray' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  brand: string

  @ApiProperty({ example: 'BeneVision N12' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  model: string

  @ApiProperty({ description: 'Serie del fabricante; marca+modelo+serie son únicos por hospital' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  serialNumber: string

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  @IsIn(EQUIPMENT_CATEGORIES)
  category: EquipmentCategory

  @ApiProperty({ enum: EQUIPMENT_RISK_CLASSES })
  @IsIn(EQUIPMENT_RISK_CLASSES)
  riskClass: EquipmentRiskClass

  @ApiPropertyOptional({ format: 'uuid', description: 'Consultorio de la sede actual' })
  @IsOptional()
  @IsUUID()
  roomId?: string

  @ApiPropertyOptional({ example: 'Pasillo norte, segundo piso' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  locationNotes?: string

  @ApiProperty({ example: '2025-03-15' })
  @Matches(DATE, { message: 'acquisitionDate debe tener formato AAAA-MM-DD' })
  acquisitionDate: string

  @ApiPropertyOptional({ example: '2028-03-15' })
  @IsOptional()
  @Matches(DATE, { message: 'warrantyUntil debe tener formato AAAA-MM-DD' })
  warrantyUntil?: string

  @ApiProperty({ example: 120, description: 'Vida útil en meses (1 a 600)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths: number

  @ApiProperty({ example: '15000000.00', description: 'Valor de adquisición (COP, hasta 2 decimales)' })
  @IsNumberString()
  @Matches(MONEY, { message: 'acquisitionCost debe ser un valor monetario con hasta 2 decimales' })
  acquisitionCost: string

  @ApiPropertyOptional({ example: '0', description: 'Valor residual estimado (por defecto 0; no mayor al de adquisición)' })
  @IsOptional()
  @IsNumberString()
  @Matches(MONEY, { message: 'residualValue debe ser un valor monetario con hasta 2 decimales' })
  residualValue?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Proveedor (referencia suelta, sin vínculo duro)' })
  @IsOptional()
  @IsUUID()
  supplierId?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  supplierName?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string
}

/** Datos de la hoja de vida (no el código, la sede, el estado ni el consultorio: tienen sus propios endpoints). */
export class UpdateEquipmentRequestDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  brand?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  model?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  serialNumber?: string

  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  category?: EquipmentCategory

  @ApiPropertyOptional({ enum: EQUIPMENT_RISK_CLASSES })
  @IsOptional()
  @IsIn(EQUIPMENT_RISK_CLASSES)
  riskClass?: EquipmentRiskClass

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE, { message: 'acquisitionDate debe tener formato AAAA-MM-DD' })
  acquisitionDate?: string

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(DATE, { message: 'warrantyUntil debe tener formato AAAA-MM-DD' })
  warrantyUntil?: string | null

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths?: number

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  @Matches(MONEY, { message: 'acquisitionCost debe ser un valor monetario con hasta 2 decimales' })
  acquisitionCost?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  @Matches(MONEY, { message: 'residualValue debe ser un valor monetario con hasta 2 decimales' })
  residualValue?: string

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  supplierId?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  supplierName?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  locationNotes?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null
}

export class ChangeEquipmentStatusRequestDto {
  @ApiProperty({ enum: EQUIPMENT_SETTABLE_STATUSES })
  @IsIn(EQUIPMENT_SETTABLE_STATUSES)
  status: (typeof EQUIPMENT_SETTABLE_STATUSES)[number]

  @ApiProperty({ description: 'Obligatorio para dejar el equipo fuera de servicio' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class DecommissionEquipmentRequestDto {
  @ApiProperty({ description: 'Motivo de la baja (estado final)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string
}

export class MoveEquipmentRequestDto {
  @ApiProperty({ format: 'uuid', nullable: true, description: 'Consultorio de la sede actual, o null para dejarlo sin consultorio' })
  @IsOptional()
  @IsUUID()
  roomId: string | null

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class TransferEquipmentRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Sede de destino (debe ser distinta y debes tener acceso a ella)' })
  @IsUUID()
  toFacilityId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Consultorio de la sede de destino' })
  @IsOptional()
  @IsUUID()
  toRoomId?: string

  @ApiProperty({ description: 'Motivo del traslado' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string
}

export class CreateCertificationRequestDto {
  @ApiProperty({ enum: CERTIFICATION_KINDS })
  @IsIn(CERTIFICATION_KINDS)
  kind: CertificationKind

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  certificateNumber: string

  @ApiProperty({ description: 'Entidad o laboratorio que emite' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  issuedBy: string

  @ApiProperty({ example: '2026-11-01' })
  @Matches(DATE, { message: 'performedAt debe tener formato AAAA-MM-DD' })
  performedAt: string

  @ApiProperty({ example: '2027-11-01' })
  @Matches(DATE, { message: 'validUntil debe tener formato AAAA-MM-DD' })
  validUntil: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string
}

export class EquipmentQueryRequestDto {
  @ApiPropertyOptional({ enum: EQUIPMENT_STATUSES })
  @IsOptional()
  @IsIn(EQUIPMENT_STATUSES)
  status?: EquipmentStatus

  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  category?: EquipmentCategory

  @ApiPropertyOptional({ enum: EQUIPMENT_RISK_CLASSES })
  @IsOptional()
  @IsIn(EQUIPMENT_RISK_CLASSES)
  riskClass?: EquipmentRiskClass

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roomId?: string

  @ApiPropertyOptional({ description: 'Código, nombre, marca, modelo o serie' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @ApiPropertyOptional({ description: 'Con garantía vigente a esta fecha o que vence antes de N días' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ALERT_DAYS)
  warrantyExpiringInDays?: number

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Adquiridos desde (inclusive)' })
  @IsOptional()
  @IsDateString({ strict: true })
  acquiredFrom?: string

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Adquiridos hasta (inclusive)' })
  @IsOptional()
  @IsDateString({ strict: true })
  acquiredTo?: string

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number
}

export class EquipmentAlertsQueryRequestDto {
  @ApiPropertyOptional({ default: 30, description: 'Ventana de aviso en días (0 a 365); incluye lo ya vencido' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ALERT_DAYS)
  days?: number
}

export class DepreciationQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-17', description: 'Fecha de corte (por defecto hoy)' })
  @IsOptional()
  @Matches(DATE, { message: 'asOf debe tener formato AAAA-MM-DD' })
  asOf?: string
}
