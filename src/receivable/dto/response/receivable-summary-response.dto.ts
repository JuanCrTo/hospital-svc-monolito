import { ApiProperty } from '@nestjs/swagger'
import { AGING_BUCKET_KEYS, AgingBucketKey } from '../../constants/receivable.constants'

export class ReceivableSummaryResponseDto {
  @ApiProperty({ example: '2026-11-14' })
  asOf: string

  @ApiProperty({ example: 12000000, description: 'Cartera total' })
  total: number

  @ApiProperty({ example: 4000000, description: 'Cartera vencida' })
  overdue: number

  @ApiProperty({ example: 33.33, description: '% vencida' })
  overduePercentage: number

  @ApiProperty({ example: 25 })
  invoiceCount: number

  @ApiProperty({ example: 2500000, description: 'Recaudo del mes (pagos aprobados)' })
  collectedThisMonth: number

  @ApiProperty({ example: 30000000, description: 'Facturación emitida en el periodo DSO' })
  billedInPeriod: number

  @ApiProperty({ example: 90 })
  dsoPeriodDays: number

  @ApiProperty({ example: 36, nullable: true, description: 'DSO aproximado = cartera / facturación del periodo × días' })
  dso: number | null
}

export class ProvisionBucketDto {
  @ApiProperty({ enum: AGING_BUCKET_KEYS })
  key: AgingBucketKey

  @ApiProperty({ example: 'Más de 360 días' })
  label: string

  @ApiProperty({ example: 1000000 })
  balance: number

  @ApiProperty({ example: 100 })
  rate: number

  @ApiProperty({ example: 1000000 })
  provision: number
}

export class ProvisionResponseDto {
  @ApiProperty({ example: '2026-11-14' })
  asOf: string

  @ApiProperty({ type: [ProvisionBucketDto] })
  buckets: ProvisionBucketDto[]

  @ApiProperty({ example: 12000000 })
  totalBalance: number

  @ApiProperty({ example: 1500000 })
  totalProvision: number
}
