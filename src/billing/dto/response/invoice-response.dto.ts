import { ApiProperty } from '@nestjs/swagger'
import { INVOICE_STATUSES } from '../../constants/billing.constants'
import { PaymentResponseDto } from './payment-response.dto'

export class InvoiceLineResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 1 })
  position: number

  @ApiProperty({ example: '890201' })
  serviceCode: string

  @ApiProperty({ example: 'Consulta de primera vez por medicina especializada' })
  description: string

  @ApiProperty({ example: 1 })
  quantity: number

  @ApiProperty({ example: 85000 })
  unitPrice: number

  @ApiProperty({ example: 0 })
  discount: number

  @ApiProperty({ example: 0 })
  taxRate: number

  @ApiProperty({ example: 0 })
  taxAmount: number

  @ApiProperty({ example: 85000 })
  total: number
}

export class InvoiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ nullable: true, example: 'FAC-2026-000001' })
  number: string | null

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ enum: INVOICE_STATUSES })
  status: string

  @ApiProperty({ example: 'COP' })
  currency: string

  @ApiProperty({ example: 85000 })
  subtotal: number

  @ApiProperty({ example: 0 })
  discountTotal: number

  @ApiProperty({ example: 0 })
  taxTotal: number

  @ApiProperty({ example: 85000 })
  total: number

  @ApiProperty({ example: 35000 })
  amountPaid: number

  @ApiProperty({ example: 0, description: 'Total acreditado con notas crédito' })
  creditedTotal: number

  @ApiProperty({ example: 50000 })
  balance: number

  @ApiProperty({ example: false, description: 'Tiene saldo y la fecha de vencimiento ya pasó' })
  isOverdue: boolean

  @ApiProperty({ format: 'uuid', nullable: true })
  appointmentId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  insuranceCoverageId: string | null

  @ApiProperty({ enum: ['patient', 'payer'], description: 'A quién se cobra: al paciente o a su EPS/aseguradora (cuenta al pagador)' })
  billTo: 'patient' | 'payer'

  @ApiProperty({ format: 'uuid', nullable: true, description: 'Pagador de la cuenta' })
  payerId: string | null

  @ApiProperty({ format: 'uuid', nullable: true, description: 'Agrupa la cuenta al pagador y la factura al paciente de la misma atención' })
  accountGroupId: string | null

  @ApiProperty({ nullable: true })
  notes: string | null

  @ApiProperty({ nullable: true })
  issuedAt: Date | null

  @ApiProperty({ nullable: true, example: '2026-12-15' })
  dueDate: string | null

  @ApiProperty({ nullable: true })
  paidAt: Date | null

  @ApiProperty({ nullable: true })
  voidedAt: Date | null

  @ApiProperty({ nullable: true })
  voidReason: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [InvoiceLineResponseDto], required: false })
  lines?: InvoiceLineResponseDto[]

  @ApiProperty({ type: [PaymentResponseDto], required: false })
  payments?: PaymentResponseDto[]
}

export class BillingSummaryResponseDto {
  @ApiProperty({ example: 'COP' })
  currency: string

  @ApiProperty({ example: 250000 })
  totalBilled: number

  @ApiProperty({ example: 150000 })
  totalPaid: number

  @ApiProperty({ example: 100000 })
  outstandingBalance: number

  @ApiProperty({ example: 0 })
  overdueBalance: number

  @ApiProperty({ example: 2 })
  openInvoices: number
}
