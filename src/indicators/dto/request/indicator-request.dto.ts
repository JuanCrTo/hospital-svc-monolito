import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min
} from 'class-validator'
import {
  GOOD_DIRECTIONS,
  INDICATOR_SOURCES,
  INDICATOR_UNITS,
  IndicatorSource,
  MAX_PAGE_SIZE,
  SNAPSHOT_STATUSES
} from '../../constants/indicator.constants'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_MSG = 'debe tener el formato AAAA-MM-DD'
const FACILITY = /^(all|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/
const NUM = { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 4 }

export class CreateDefinitionRequestDto {
  @ApiProperty({ example: 'NO_SHOW' })
  @IsString({ message: 'El código es obligatorio' })
  @Matches(/^[A-Z0-9][A-Z0-9_]{1,39}$/, { message: 'El código debe tener 2 a 40 caracteres: mayúsculas, números y guion bajo' })
  code: string

  @ApiProperty() @IsString({ message: 'El nombre es obligatorio' }) @IsNotEmpty({ message: 'El nombre es obligatorio' }) @MaxLength(200) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiProperty({ enum: INDICATOR_SOURCES }) @IsIn(INDICATOR_SOURCES, { message: 'La fuente no está registrada' }) source: IndicatorSource
  @ApiPropertyOptional({ enum: INDICATOR_UNITS, description: 'Por defecto, la unidad natural de la fuente' })
  @IsOptional()
  @IsIn(INDICATOR_UNITS, { message: 'La unidad no es válida' })
  unit?: (typeof INDICATOR_UNITS)[number]

  @ApiProperty({ enum: GOOD_DIRECTIONS, description: 'higher: mayor es mejor; lower: menor es mejor' })
  @IsIn(GOOD_DIRECTIONS, { message: 'El sentido debe ser higher o lower' })
  goodDirection: 'higher' | 'lower'
}

export class UpdateDefinitionRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty({ message: 'El nombre no puede quedar vacío' }) @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean({ message: 'active debe ser booleano' }) active?: boolean
}

export class CreateTargetRequestDto {
  @ApiProperty() @IsUUID('all', { message: 'La definición no es válida' }) definitionId: string
  @ApiPropertyOptional({ description: 'Sede; si se omite, la meta aplica a todo el hospital' })
  @IsOptional()
  @IsUUID('all', { message: 'La sede no es válida' })
  facilityId?: string

  @ApiProperty({ example: '2026-01-01' }) @Matches(DATE, { message: `La vigencia ${DATE_MSG}` }) validFrom: string
  @ApiProperty({ description: 'Umbral verde' })
  @Type(() => Number)
  @IsNumber(NUM, { message: 'El umbral verde debe ser numérico' })
  greenThreshold: number
  @ApiProperty({ description: 'Umbral amarillo' })
  @Type(() => Number)
  @IsNumber(NUM, { message: 'El umbral amarillo debe ser numérico' })
  yellowThreshold: number
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber(NUM, { message: 'La meta debe ser numérica' }) targetValue?: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string
}

export class TargetQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('all') definitionId?: string
  @ApiPropertyOptional({ description: 'UUID de sede; "hospital" para las metas generales' })
  @IsOptional()
  @Matches(/^(hospital|[0-9a-fA-F-]{36})$/, { message: 'La sede debe ser un UUID o "hospital"' })
  facilityId?: string
}

export class EffectiveTargetQueryRequestDto {
  @ApiProperty() @IsUUID('all') definitionId: string
  @ApiPropertyOptional() @IsOptional() @IsUUID('all') facilityId?: string
  @ApiProperty({ description: 'Fecha de referencia (cierre del periodo)' }) @Matches(DATE, { message: `La fecha ${DATE_MSG}` }) date: string
}

export class RunSnapshotsRequestDto {
  @ApiProperty({ example: '2026-10-01' }) @Matches(DATE, { message: `El inicio del periodo ${DATE_MSG}` }) periodStart: string
  @ApiProperty({ example: '2026-10-31' }) @Matches(DATE, { message: `El fin del periodo ${DATE_MSG}` }) periodEnd: string
  @ApiPropertyOptional({ description: 'UUID de una sede autorizada o "all". Por defecto, la sede activa.' })
  @IsOptional()
  @Matches(FACILITY, { message: 'La sede debe ser un UUID o "all"' })
  facilityId?: string

  @ApiPropertyOptional({ description: 'Definiciones a calcular; por defecto, todas las activas' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true, message: 'Cada definición debe ser un UUID' })
  definitionIds?: string[]
}

export class PageQueryRequestDto {
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_PAGE_SIZE) pageSize?: number
}

export class SnapshotQueryRequestDto extends PageQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('all') definitionId?: string
  @ApiPropertyOptional({ description: 'UUID de sede o "all". Por defecto, la sede activa.' })
  @IsOptional()
  @Matches(FACILITY, { message: 'La sede debe ser un UUID o "all"' })
  facilityId?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `La fecha inicial ${DATE_MSG}` }) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `La fecha final ${DATE_MSG}` }) to?: string
  @ApiPropertyOptional({ enum: SNAPSHOT_STATUSES })
  @IsOptional()
  @IsIn(SNAPSHOT_STATUSES, { message: 'El estado del semáforo no es válido' })
  status?: string
}

export class SeriesQueryRequestDto {
  @ApiPropertyOptional({ description: 'UUID de sede. Por defecto, la sede activa.' }) @IsOptional() @IsUUID('all') facilityId?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `La fecha inicial ${DATE_MSG}` }) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `La fecha final ${DATE_MSG}` }) to?: string
}

export class AlertQueryRequestDto {
  @ApiPropertyOptional({ description: 'UUID de sede o "all". Por defecto, la sede activa.' })
  @IsOptional()
  @Matches(FACILITY, { message: 'La sede debe ser un UUID o "all"' })
  facilityId?: string
}
