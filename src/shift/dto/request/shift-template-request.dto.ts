import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator'
import { SHIFT_TEMPLATE_STATUSES, SHIFT_TYPES, ShiftTemplateStatus, ShiftType } from '../../constants/shift.constants'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export class CreateShiftTemplateRequestDto {
  @ApiProperty({ example: 'MAN-A', description: 'Código único en el hospital' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,30}$/)
  code: string

  @ApiProperty({ example: 'Mañana' })
  @IsString()
  @MaxLength(120)
  name: string

  @ApiProperty({ enum: SHIFT_TYPES })
  @IsIn(SHIFT_TYPES)
  shiftType: ShiftType

  @ApiProperty({ example: '07:00' })
  @Matches(TIME)
  startTime: string

  @ApiProperty({ example: '19:00', description: 'Si es menor que la hora de inicio, el turno cruza la medianoche' })
  @Matches(TIME)
  endTime: string

  @ApiPropertyOptional({ default: 1, description: 'Personal mínimo requerido' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  minStaff?: number

  @ApiPropertyOptional({ example: '#2f80ed' })
  @IsOptional()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  color?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede a la que aplica (por defecto, la sede activa)' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ description: 'true = plantilla válida en todas las sedes del hospital' })
  @IsOptional()
  @IsBoolean()
  allFacilities?: boolean

  @ApiPropertyOptional({ format: 'uuid', description: 'Departamento al que aplica el personal mínimo' })
  @IsOptional()
  @IsUUID()
  departmentId?: string
}

export class UpdateShiftTemplateRequestDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string

  @ApiPropertyOptional({ enum: SHIFT_TYPES })
  @IsOptional()
  @IsIn(SHIFT_TYPES)
  shiftType?: ShiftType

  @ApiPropertyOptional({ example: '07:00', description: 'No cambia turnos ya programados (conservan sus instantes)' })
  @IsOptional()
  @Matches(TIME)
  startTime?: string

  @ApiPropertyOptional({ example: '19:00' })
  @IsOptional()
  @Matches(TIME)
  endTime?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  minStaff?: number

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  color?: string

  @ApiPropertyOptional({ enum: SHIFT_TEMPLATE_STATUSES })
  @IsOptional()
  @IsIn(SHIFT_TEMPLATE_STATUSES)
  status?: ShiftTemplateStatus
}
