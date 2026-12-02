import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator'
import { EMERGENCY_VISIT_STATUSES, EmergencyVisitStatus } from '../../constants/emergency.constants'

export class EmergencyVisitQueryRequestDto {
  @ApiPropertyOptional({ enum: EMERGENCY_VISIT_STATUSES })
  @IsOptional()
  @IsIn(EMERGENCY_VISIT_STATUSES)
  status?: EmergencyVisitStatus

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ description: 'Llegada desde (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ description: 'Llegada hasta (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  to?: string
}

export class EmergencyMetricsQueryRequestDto {
  @ApiPropertyOptional({ description: 'Llegada desde (ISO 8601); por defecto, últimas 24 h' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ description: 'Llegada hasta (ISO 8601); por defecto, ahora' })
  @IsOptional()
  @IsDateString()
  to?: string
}
