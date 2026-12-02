import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { AGING_BUCKET_KEYS, AgingBucketKey, DEBTOR_TYPES, DebtorType } from '../../constants/receivable.constants'

export class AgingBucketAmountDto {
  @ApiProperty({ enum: AGING_BUCKET_KEYS })
  key: AgingBucketKey

  @ApiProperty({ example: '31-60 días' })
  label: string

  @ApiProperty({ example: 1250000 })
  amount: number

  @ApiProperty({ example: 3 })
  invoiceCount: number
}

export class AgingGroupResponseDto {
  @ApiProperty({ enum: DEBTOR_TYPES })
  debtorType: DebtorType

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Id del pagador (null en particulares)' })
  payerId: string | null

  @ApiProperty({ example: 'EPS Sanitas' })
  name: string

  @ApiPropertyOptional({ example: '800251440', nullable: true })
  nit: string | null

  @ApiProperty({ type: [AgingBucketAmountDto] })
  buckets: AgingBucketAmountDto[]

  @ApiProperty({ example: 5400000 })
  total: number

  @ApiProperty({ example: 2100000 })
  overdue: number

  @ApiProperty({ example: 9 })
  invoiceCount: number
}

export class AgingResponseDto {
  @ApiProperty({ example: '2026-11-14' })
  asOf: string

  @ApiProperty({ type: [AgingGroupResponseDto] })
  groups: AgingGroupResponseDto[]

  @ApiProperty({ type: [AgingBucketAmountDto] })
  totals: AgingBucketAmountDto[]

  @ApiProperty({ example: 12000000 })
  total: number

  @ApiProperty({ example: 4000000 })
  overdue: number

  @ApiProperty({ example: 25 })
  invoiceCount: number
}
