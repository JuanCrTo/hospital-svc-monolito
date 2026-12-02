import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested
} from 'class-validator'
import { FOLLOW_UP_CATEGORIES, FOLLOW_UP_PLAN_STATUSES, FollowUpCategory, FollowUpPlanStatus } from '../../constants/follow-up.constants'
import { CreateFollowUpTaskRequestDto } from './follow-up-task-request.dto'

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)
/** Formato CIE-10 (ej. I10, E11.9). */
const ICD10_PATTERN = /^[A-Z][0-9]{2}(\.?[0-9A-Z]{1,4})?$/

export class CreateFollowUpPlanRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Encuentro desde el que se origina el plan' })
  @IsOptional()
  @IsUUID()
  encounterId?: string

  @ApiProperty({ enum: FOLLOW_UP_CATEGORIES, example: 'hipertension' })
  @IsIn(FOLLOW_UP_CATEGORIES)
  category: FollowUpCategory

  @ApiProperty({ example: 'Control de hipertensión arterial' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string

  @ApiProperty({ example: 'Mantener PA < 140/90 mmHg en 3 meses' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  goal: string

  @ApiPropertyOptional({ example: 'I10', description: 'Código CIE-10' })
  @IsOptional()
  @Transform(upper)
  @Matches(ICD10_PATTERN, { message: 'diagnosisCode must be a valid ICD-10 code' })
  diagnosisCode?: string

  @ApiPropertyOptional({ example: 'Hipertensión esencial (primaria)' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  diagnosisDescription?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Por defecto, el usuario que crea el plan' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string

  @ApiPropertyOptional({ example: '2026-11-13', description: 'Por defecto, hoy' })
  @IsOptional()
  @IsDateString({ strict: true })
  startDate?: string

  @ApiPropertyOptional({ example: '2027-02-13' })
  @IsOptional()
  @IsDateString({ strict: true })
  expectedEndDate?: string

  @ApiPropertyOptional({ type: [CreateFollowUpTaskRequestDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateFollowUpTaskRequestDto)
  tasks?: CreateFollowUpTaskRequestDto[]

  @ApiPropertyOptional({ example: true, description: 'Notificar al paciente (por defecto true)' })
  @IsOptional()
  @IsBoolean()
  notifyPatient?: boolean
}

export class UpdateFollowUpPlanRequestDto {
  @ApiPropertyOptional({ example: 'Control de hipertensión arterial' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  goal?: string

  @ApiPropertyOptional({ example: 'I10' })
  @IsOptional()
  @Transform(upper)
  @Matches(ICD10_PATTERN, { message: 'diagnosisCode must be a valid ICD-10 code' })
  diagnosisCode?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  diagnosisDescription?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string

  @ApiPropertyOptional({ example: '2027-02-13' })
  @IsOptional()
  @IsDateString({ strict: true })
  expectedEndDate?: string
}

export class ChangeFollowUpPlanStatusRequestDto {
  @ApiProperty({ enum: FOLLOW_UP_PLAN_STATUSES, example: 'en_pausa' })
  @IsIn(FOLLOW_UP_PLAN_STATUSES)
  status: FollowUpPlanStatus

  @ApiPropertyOptional({ example: 'Paciente hospitalizado' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}

export class FollowUpPlanQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ enum: FOLLOW_UP_PLAN_STATUSES })
  @IsOptional()
  @IsIn(FOLLOW_UP_PLAN_STATUSES)
  status?: FollowUpPlanStatus

  @ApiPropertyOptional({ enum: FOLLOW_UP_CATEGORIES })
  @IsOptional()
  @IsIn(FOLLOW_UP_CATEGORIES)
  category?: FollowUpCategory

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  facilityId?: string
}
