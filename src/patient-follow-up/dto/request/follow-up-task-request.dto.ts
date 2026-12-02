import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'
import {
  FOLLOW_UP_TASK_CLOSING_STATUSES,
  FOLLOW_UP_TASK_STATUSES,
  FOLLOW_UP_TASK_TYPES,
  FOLLOW_UP_TASKS_MAX_LIMIT,
  FollowUpTaskClosingStatus,
  FollowUpTaskStatus,
  FollowUpTaskType
} from '../../constants/follow-up.constants'

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)

export class CreateFollowUpTaskRequestDto {
  @ApiProperty({ enum: FOLLOW_UP_TASK_TYPES, example: 'control' })
  @IsIn(FOLLOW_UP_TASK_TYPES)
  taskType: FollowUpTaskType

  @ApiProperty({ example: 'Control de tensión arterial a 30 días' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string

  @ApiPropertyOptional({ example: 'Traer registro domiciliario de PA' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string

  @ApiProperty({ example: '2026-12-15', description: 'Fecha objetivo (YYYY-MM-DD)' })
  @IsDateString({ strict: true })
  dueDate: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Por defecto, el responsable del plan' })
  @IsOptional()
  @IsUUID()
  assignedTo?: string
}

export class CompleteFollowUpTaskRequestDto {
  @ApiProperty({ enum: FOLLOW_UP_TASK_CLOSING_STATUSES, example: 'realizada' })
  @IsIn(FOLLOW_UP_TASK_CLOSING_STATUSES)
  status: FollowUpTaskClosingStatus

  @ApiPropertyOptional({ example: 'PA 128/82, adherente al tratamiento' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  result?: string
}

export class FollowUpTaskQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Responsable de la tarea' })
  @IsOptional()
  @IsUUID()
  assignedTo?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede del plan (por defecto, todas las del tenant)' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Tareas con fecha objetivo <= esta fecha' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueBefore?: string

  @ApiPropertyOptional({ enum: FOLLOW_UP_TASK_STATUSES, description: 'Sin valor: pendientes y vencidas' })
  @IsOptional()
  @IsIn(FOLLOW_UP_TASK_STATUSES)
  status?: FollowUpTaskStatus

  @ApiPropertyOptional({ example: 100, maximum: FOLLOW_UP_TASKS_MAX_LIMIT })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(FOLLOW_UP_TASKS_MAX_LIMIT)
  limit?: number
}
