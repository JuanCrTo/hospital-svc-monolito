import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsOptional, IsUUID } from 'class-validator'

/** Cupos libres de un profesional (usuario) en la sede actual. */
export class StaffAvailabilityQueryRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Usuario del profesional' })
  @IsUUID()
  providerId: string

  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha inicial (YYYY-MM-DD). Por defecto, hoy en la zona de la sede' })
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string

  @ApiPropertyOptional({ example: '2026-11-28', description: 'Fecha final (YYYY-MM-DD). Máximo 31 días' })
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string
}
