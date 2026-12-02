import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import {
  COLLECTION_ACTION_RESULTS,
  COLLECTION_ACTION_TYPES,
  CollectionActionResult,
  CollectionActionType,
  DEBTOR_TYPES,
  DebtorType
} from '../../constants/receivable.constants'

export class CreateCollectionActionRequestDto {
  @ApiProperty({ enum: DEBTOR_TYPES })
  @IsIn(DEBTOR_TYPES)
  debtorType: DebtorType

  @ApiProperty({ format: 'uuid', description: 'Id del pagador o del paciente' })
  @IsUUID()
  debtorId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Factura gestionada (opcional)' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Acuerdo de pago relacionado (opcional)' })
  @IsOptional()
  @IsUUID()
  agreementId?: string

  @ApiProperty({ enum: COLLECTION_ACTION_TYPES })
  @IsIn(COLLECTION_ACTION_TYPES)
  type: CollectionActionType

  @ApiProperty({ enum: COLLECTION_ACTION_RESULTS })
  @IsIn(COLLECTION_ACTION_RESULTS)
  result: CollectionActionResult

  @ApiProperty({ example: 'Se contactó a cartera de la EPS; promete pago el día 30.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  notes: string

  @ApiPropertyOptional({ example: 'Analista de cuentas médicas' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  contactName?: string

  @ApiPropertyOptional({ example: '2026-11-14T10:00:00Z', description: 'Fecha de la gestión (por defecto ahora)' })
  @IsOptional()
  @IsISO8601()
  performedAt?: string

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsISO8601({ strict: true })
  nextContactDate?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Responsable (por defecto el usuario actual)' })
  @IsOptional()
  @IsUUID()
  responsibleUserId?: string
}
