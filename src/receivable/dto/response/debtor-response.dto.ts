import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { AGING_BUCKET_KEYS, AgingBucketKey, DEBTOR_TYPES, DebtorType } from '../../constants/receivable.constants'
import { AgingBucketAmountDto } from './aging-response.dto'

export class DebtorPaymentDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiPropertyOptional({ example: 'RC-000123', nullable: true })
  receiptNumber: string | null

  @ApiProperty({ example: 50000 })
  amount: number

  @ApiProperty({ example: 'transfer' })
  method: string

  @ApiPropertyOptional({ nullable: true })
  paidAt: Date | null
}

export class DebtorInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiPropertyOptional({ example: 'FE-000045', nullable: true })
  number: string | null

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ example: 'Ana María Gómez' })
  patientName: string

  @ApiProperty()
  issuedAt: Date

  @ApiProperty({ example: '2026-10-15' })
  dueDate: string

  @ApiProperty({ example: 30 })
  daysOverdue: number

  @ApiProperty({ enum: AGING_BUCKET_KEYS })
  bucket: AgingBucketKey

  @ApiProperty({ example: 300000 })
  total: number

  @ApiProperty({ example: 100000 })
  paid: number

  @ApiProperty({ example: 200000 })
  balance: number

  @ApiProperty({ type: [DebtorPaymentDto], description: 'Abonos aprobados a la fecha de corte' })
  payments: DebtorPaymentDto[]
}

export class DebtorResponseDto {
  @ApiProperty({ example: '2026-11-14' })
  asOf: string

  @ApiProperty({ enum: DEBTOR_TYPES })
  debtorType: DebtorType

  @ApiProperty({ format: 'uuid' })
  debtorId: string

  @ApiProperty({ example: 'EPS Sanitas' })
  name: string

  @ApiPropertyOptional({ example: '800251440', nullable: true, description: 'NIT o documento' })
  document: string | null

  @ApiProperty({ example: 1500000 })
  total: number

  @ApiProperty({ example: 700000 })
  overdue: number

  @ApiProperty({ example: 120, description: 'Máximo de días de mora' })
  maxDaysOverdue: number

  @ApiProperty({ type: [AgingBucketAmountDto] })
  buckets: AgingBucketAmountDto[]

  @ApiProperty({ type: [DebtorInvoiceDto] })
  invoices: DebtorInvoiceDto[]
}
