import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator'
import { PROCEDURE_STATUSES, ProcedureStatus } from '../../constants/procedure.constants'

export class ProcedureQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  encounterId?: string

  @ApiPropertyOptional({ enum: PROCEDURE_STATUSES })
  @IsOptional()
  @IsIn(PROCEDURE_STATUSES)
  status?: ProcedureStatus

  @ApiPropertyOptional({ format: 'uuid', description: 'Profesional responsable o ejecutor' })
  @IsOptional()
  @IsUUID()
  professionalId?: string

  @ApiPropertyOptional({ description: 'Límite inferior ISO (fecha programada o de solicitud)' })
  @IsOptional()
  @IsISO8601()
  from?: string

  @ApiPropertyOptional({ description: 'Límite superior ISO' })
  @IsOptional()
  @IsISO8601()
  to?: string
}

export class ProcedureAgendaQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-20', description: 'Día (YYYY-MM-DD); por defecto hoy' })
  @IsOptional()
  @IsISO8601({ strict: true })
  date?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  professionalId?: string
}
