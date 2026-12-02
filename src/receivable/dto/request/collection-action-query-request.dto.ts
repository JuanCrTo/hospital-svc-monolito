import { ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsIn, IsInt, IsISO8601, IsOptional, IsUUID, Max, Min } from 'class-validator'
import { COLLECTION_ACTION_TYPES, CollectionActionType, DEBTOR_TYPES, DebtorType } from '../../constants/receivable.constants'

export class CollectionActionQueryRequestDto {
  @ApiPropertyOptional({ enum: DEBTOR_TYPES })
  @IsOptional()
  @IsIn(DEBTOR_TYPES)
  debtorType?: DebtorType

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  debtorId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string

  @ApiPropertyOptional({ enum: COLLECTION_ACTION_TYPES })
  @IsOptional()
  @IsIn(COLLECTION_ACTION_TYPES)
  type?: CollectionActionType

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsISO8601()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsISO8601()
  to?: string

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number

  @ApiPropertyOptional({ example: 50, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number
}

/** Agenda de próximos contactos. */
export class CollectionAgendaQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-14', description: 'Desde (por defecto sin límite: incluye atrasados)' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Hasta (por defecto hoy + 7 días)' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string
}
