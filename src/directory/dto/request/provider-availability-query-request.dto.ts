import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsOptional, IsUUID } from 'class-validator'

export class ProviderAvailabilityQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Sede (si se omite, todas las sedes del profesional)' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha inicial (YYYY-MM-DD). Por defecto hoy' })
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string

  @ApiPropertyOptional({ example: '2026-11-28', description: 'Fecha final (YYYY-MM-DD). Máximo 31 días' })
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string
}
