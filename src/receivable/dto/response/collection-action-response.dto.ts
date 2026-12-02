import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  COLLECTION_ACTION_RESULTS,
  COLLECTION_ACTION_TYPES,
  CollectionActionResult,
  CollectionActionType,
  DEBTOR_TYPES,
  DebtorType
} from '../../constants/receivable.constants'

export class CollectionActionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: DEBTOR_TYPES })
  debtorType: DebtorType

  @ApiProperty({ format: 'uuid' })
  debtorId: string

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  invoiceId: string | null

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  agreementId: string | null

  @ApiProperty({ enum: COLLECTION_ACTION_TYPES })
  type: CollectionActionType

  @ApiProperty({ enum: COLLECTION_ACTION_RESULTS })
  result: CollectionActionResult

  @ApiProperty()
  notes: string

  @ApiPropertyOptional({ nullable: true })
  contactName: string | null

  @ApiProperty()
  performedAt: Date

  @ApiPropertyOptional({ example: '2026-11-30', nullable: true })
  nextContactDate: string | null

  @ApiProperty({ format: 'uuid' })
  responsibleUserId: string

  @ApiProperty({ format: 'uuid' })
  createdBy: string

  @ApiProperty()
  createdAt: Date
}

export class CollectionActionPageResponseDto {
  @ApiProperty({ type: [CollectionActionResponseDto] })
  items: CollectionActionResponseDto[]

  @ApiProperty({ example: 120 })
  total: number

  @ApiProperty({ example: 1 })
  page: number

  @ApiProperty({ example: 50 })
  limit: number
}
