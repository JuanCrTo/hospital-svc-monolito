import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export class CreateShiftAssignmentRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Ficha de empleado' })
  @IsUUID()
  employeeId: string

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  templateId: string

  @ApiProperty({ example: '2026-12-01', description: 'Fecha local de la sede en que inicia el turno' })
  @Matches(DATE)
  shiftDate: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string
}

export class CancelShiftAssignmentRequestDto {
  @ApiProperty({ description: 'Motivo (obligatorio)' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string
}

export class ShiftAssignmentQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @Matches(DATE)
  from?: string

  @ApiPropertyOptional({ example: '2026-12-07' })
  @IsOptional()
  @Matches(DATE)
  to?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  employeeId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  status?: string
}
