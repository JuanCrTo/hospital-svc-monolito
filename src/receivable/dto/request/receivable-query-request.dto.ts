import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsISO8601, IsOptional, IsUUID } from 'class-validator'

/** Filtros del estado de cartera. */
export class ReceivableQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha de corte (por defecto hoy)' })
  @IsOptional()
  @IsISO8601({ strict: true })
  asOf?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Filtra por sede' })
  @IsOptional()
  @IsUUID()
  facilityId?: string
}

export class AgingQueryRequestDto extends ReceivableQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filtra por pagador' })
  @IsOptional()
  @IsUUID()
  payerId?: string
}
