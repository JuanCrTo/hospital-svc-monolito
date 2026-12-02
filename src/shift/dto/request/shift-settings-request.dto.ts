import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export class UpdateShiftSettingsRequestDto {
  @ApiPropertyOptional({ example: 660, description: 'Descanso mínimo entre turnos (minutos, 0-1440)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  minRestMinutes?: number

  @ApiPropertyOptional({ example: 2880, description: 'Tope de minutos programados por semana (60-10080)' })
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(10080)
  maxWeeklyMinutes?: number

  @ApiPropertyOptional({ example: '19:00', description: 'Inicio de la franja nocturna' })
  @IsOptional()
  @Matches(TIME)
  nightStart?: string

  @ApiPropertyOptional({ example: '06:00', description: 'Fin de la franja nocturna' })
  @IsOptional()
  @Matches(TIME)
  nightEnd?: string
}

export class CreateShiftHolidayRequestDto {
  @ApiProperty({ example: '2026-12-25' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name: string
}

export class ShiftReportQueryRequestDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from: string

  @ApiProperty({ example: '2026-12-31' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Matches(/^[0-9a-fA-F-]{36}$/)
  employeeId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Matches(/^[0-9a-fA-F-]{36}$/)
  departmentId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Horas: filtrar por sede; cobertura: usa la sede activa' })
  @IsOptional()
  @Matches(/^[0-9a-fA-F-]{36}$/)
  facilityId?: string
}
