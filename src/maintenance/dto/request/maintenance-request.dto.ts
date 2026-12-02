import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested
} from 'class-validator'
import { FREQUENCY_UNITS, ORDER_PRIORITIES, ORDER_STATUSES, ORDER_TYPES, PLAN_STATUSES } from '../../constants/maintenance.constants'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_MSG = 'debe tener el formato AAAA-MM-DD'

export class ChecklistItemDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) description: string
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isRequired?: boolean
}

export class CreatePlanRequestDto {
  @ApiProperty() @IsUUID() equipmentId: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiProperty({ enum: FREQUENCY_UNITS }) @IsIn(FREQUENCY_UNITS) frequencyUnit: 'days' | 'months'
  @ApiProperty() @IsInt() @Min(1) @Max(3650) frequencyValue: number
  @ApiPropertyOptional({ description: 'Si el equipo queda fuera de uso durante el mantenimiento' })
  @IsOptional()
  @IsBoolean()
  requiresDowntime?: boolean
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() supplierId?: string
  @ApiProperty({ example: '2026-11-18', description: 'Fecha de inicio del plan' }) @Matches(DATE, { message: `startOn ${DATE_MSG}` }) startOn: string
  @ApiPropertyOptional({ description: 'Última vez realizado (si ya se hacía)' })
  @IsOptional()
  @Matches(DATE, { message: `lastDoneOn ${DATE_MSG}` })
  lastDoneOn?: string
  @ApiPropertyOptional({ description: 'Primera fecha de vencimiento; por defecto, última/inicio + frecuencia' })
  @IsOptional()
  @Matches(DATE, { message: `firstDueOn ${DATE_MSG}` })
  firstDueOn?: string
  @ApiPropertyOptional({ type: [ChecklistItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[]
}

export class UpdatePlanRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiPropertyOptional({ enum: FREQUENCY_UNITS }) @IsOptional() @IsIn(FREQUENCY_UNITS) frequencyUnit?: 'days' | 'months'
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(3650) frequencyValue?: number
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresDowntime?: boolean
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) @IsOptional() @IsUUID() supplierId?: string
  @ApiPropertyOptional({ enum: PLAN_STATUSES }) @IsOptional() @IsIn(PLAN_STATUSES) status?: 'active' | 'inactive'
  @ApiPropertyOptional({ type: [ChecklistItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[]
}

export class PlanQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() equipmentId?: string
  @ApiPropertyOptional({ enum: PLAN_STATUSES }) @IsOptional() @IsIn(PLAN_STATUSES) status?: string
  @ApiPropertyOptional({ description: 'Solo planes vencidos a esta fecha' })
  @IsOptional()
  @Matches(DATE, { message: `dueBy ${DATE_MSG}` })
  dueBy?: string
}

export class CreateCorrectiveOrderRequestDto {
  @ApiProperty() @IsUUID() equipmentId: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) title: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string
  @ApiPropertyOptional({ enum: ORDER_PRIORITIES }) @IsOptional() @IsIn(ORDER_PRIORITIES) priority?: string
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() requiresDowntime?: boolean
}

export class GeneratePreventiveRequestDto {
  @ApiPropertyOptional({ description: 'Fecha de corte (por defecto hoy)' })
  @IsOptional()
  @Matches(DATE, { message: `asOf ${DATE_MSG}` })
  asOf?: string
}

export class ScheduleOrderRequestDto {
  @ApiProperty() @IsISO8601() scheduledFor: string
  @ApiPropertyOptional({ format: 'uuid', description: 'Técnico interno (usuario del hospital)' }) @IsOptional() @IsUUID() assignedUserId?: string
  @ApiPropertyOptional({ format: 'uuid', description: 'Proveedor externo activo' }) @IsOptional() @IsUUID() supplierId?: string
  @ApiPropertyOptional({ enum: ORDER_PRIORITIES }) @IsOptional() @IsIn(ORDER_PRIORITIES) priority?: string
}

export class UpdateOrderRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601() scheduledFor?: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() assignedUserId?: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() supplierId?: string
  @ApiPropertyOptional({ enum: ORDER_PRIORITIES }) @IsOptional() @IsIn(ORDER_PRIORITIES) priority?: string
  @ApiPropertyOptional({ description: 'Mano de obra (COP, 2 decimales)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  laborCost?: number
  @ApiPropertyOptional({ description: 'Servicio externo (requiere proveedor)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  externalCost?: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) resolution?: string
}

export class CompleteOrderRequestDto {
  @ApiProperty({ description: 'Qué se hizo' }) @IsString() @IsNotEmpty() @MaxLength(2000) resolution: string
}

export class CancelOrderRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string
}

export class AddPartRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) partCode?: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) description: string
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(999999999) quantity: number
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(999999999999) unitCost: number
}

export class AddChecklistItemRequestDto extends ChecklistItemDto {}

export class UpdateChecklistItemRequestDto {
  @ApiProperty() @IsBoolean() isDone: boolean
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) notes?: string
}

export class OrderQueryRequestDto {
  @ApiPropertyOptional({ enum: ORDER_STATUSES }) @IsOptional() @IsIn(ORDER_STATUSES) status?: string
  @ApiPropertyOptional({ enum: ORDER_TYPES }) @IsOptional() @IsIn(ORDER_TYPES) orderType?: string
  @ApiPropertyOptional() @IsOptional() @IsUUID() equipmentId?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `from ${DATE_MSG}` }) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE, { message: `to ${DATE_MSG}` }) to?: string
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number
}

export class RangeQueryRequestDto {
  @ApiProperty() @Matches(DATE, { message: `from ${DATE_MSG}` }) from: string
  @ApiProperty() @Matches(DATE, { message: `to ${DATE_MSG}` }) to: string
  @ApiPropertyOptional() @IsOptional() @IsUUID() equipmentId?: string
}

export class UpsertSettingsRequestDto {
  @ApiProperty({ description: 'Costo total por orden a partir del cual se exige aprobación (COP). Lo define el hospital.' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  highCostThreshold: number
  @ApiPropertyOptional({ default: 0, description: 'Días de tolerancia para contar un preventivo como cumplido a tiempo' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  preventiveGraceDays?: number
}
