import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  AGREEMENT_FREQUENCIES,
  AGREEMENT_STATUSES,
  AgreementFrequency,
  AgreementStatus,
  DEBTOR_TYPES,
  DebtorType,
  INSTALLMENT_STATUSES,
  InstallmentStatus
} from '../../constants/receivable.constants'

export class PaymentAgreementInvoiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  invoiceId: string

  @ApiPropertyOptional({ example: 'FE-000045', nullable: true })
  invoiceNumber: string | null

  @ApiProperty({ example: 200000 })
  balanceAtAgreement: number
}

export class PaymentAgreementInstallmentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 1 })
  number: number

  @ApiProperty({ example: '2026-12-15' })
  dueDate: string

  @ApiProperty({ example: 33333.33 })
  amount: number

  @ApiProperty({ enum: INSTALLMENT_STATUSES })
  status: InstallmentStatus

  @ApiProperty({ description: 'Vencida y sin pagar a la fecha' })
  overdue: boolean

  @ApiProperty({ example: 0 })
  daysOverdue: number

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  paymentId: string | null

  @ApiPropertyOptional({ nullable: true })
  paidAt: Date | null
}

export class PaymentAgreementResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'AP-2026-000001' })
  number: string

  @ApiProperty({ enum: DEBTOR_TYPES })
  debtorType: DebtorType

  @ApiProperty({ format: 'uuid' })
  debtorId: string

  @ApiProperty({ enum: AGREEMENT_STATUSES })
  status: AgreementStatus

  @ApiProperty({ example: 200000 })
  totalAmount: number

  @ApiProperty({ example: 100000 })
  paidAmount: number

  @ApiProperty({ example: 100000 })
  pendingAmount: number

  @ApiProperty({ example: 6 })
  installmentsCount: number

  @ApiProperty({ enum: AGREEMENT_FREQUENCIES })
  frequency: AgreementFrequency

  @ApiProperty({ example: '2026-12-15' })
  firstDueDate: string

  @ApiPropertyOptional({ nullable: true })
  notes: string | null

  @ApiPropertyOptional({ nullable: true })
  defaultedAt: Date | null

  @ApiPropertyOptional({ nullable: true })
  fulfilledAt: Date | null

  @ApiPropertyOptional({ nullable: true })
  cancelledAt: Date | null

  @ApiPropertyOptional({ nullable: true })
  cancelReason: string | null

  @ApiProperty({ format: 'uuid' })
  createdBy: string

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [PaymentAgreementInvoiceResponseDto] })
  invoices: PaymentAgreementInvoiceResponseDto[]

  @ApiProperty({ type: [PaymentAgreementInstallmentResponseDto] })
  installments: PaymentAgreementInstallmentResponseDto[]
}
