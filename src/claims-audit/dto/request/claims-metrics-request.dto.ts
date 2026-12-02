import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsOptional, IsUUID } from 'class-validator'

export class ClaimsMetricsQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-01-01', description: 'Fecha de radicación desde (inclusive)' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Fecha de radicación hasta (inclusive)' })
  @IsOptional()
  @IsDateString()
  to?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  payerId?: string
}
