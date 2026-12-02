import { ApiProperty } from '@nestjs/swagger'
import { PAYMENT_CHANNELS, PAYMENT_METHODS, PAYMENT_STATUSES } from '../../constants/billing.constants'

export class PaymentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  invoiceId: string

  @ApiProperty({ nullable: true, example: 'REC-2026-000001' })
  receiptNumber: string | null

  @ApiProperty({ example: 50000 })
  amount: number

  @ApiProperty({ example: 'COP' })
  currency: string

  @ApiProperty({ enum: PAYMENT_METHODS })
  method: string

  @ApiProperty({ enum: PAYMENT_STATUSES })
  status: string

  @ApiProperty({ enum: PAYMENT_CHANNELS })
  channel: string

  @ApiProperty({ nullable: true })
  reference: string | null

  @ApiProperty({ nullable: true })
  failureReason: string | null

  @ApiProperty({ nullable: true })
  paidAt: Date | null

  @ApiProperty()
  createdAt: Date
}
