import { ApiProperty } from '@nestjs/swagger'
import { CLAIM_FILING_STATUSES, ClaimFilingStatus, PRECHECK_SEVERITIES, PrecheckSeverity } from '../../constants/claims-audit.constants'

export class ClaimFilingInvoiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  invoiceId: string

  @ApiProperty({ nullable: true })
  invoiceNumber: string | null

  @ApiProperty()
  amount: number

  @ApiProperty()
  active: boolean
}

export class ClaimFilingResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  number: string

  @ApiProperty({ format: 'uuid' })
  payerId: string

  @ApiProperty({ nullable: true })
  payerName: string | null

  @ApiProperty({ enum: CLAIM_FILING_STATUSES })
  status: ClaimFilingStatus

  @ApiProperty()
  totalAmount: number

  @ApiProperty({ nullable: true })
  filingDate: string | null

  @ApiProperty({ nullable: true })
  payerFilingNumber: string | null

  @ApiProperty({ nullable: true, description: 'Fecha límite del pagador para glosar' })
  glosaDeadline: string | null

  @ApiProperty({ nullable: true })
  notes: string | null

  @ApiProperty({ nullable: true })
  returnReason: string | null

  @ApiProperty({ nullable: true })
  auditStartedAt: Date | null

  @ApiProperty({ nullable: true })
  approvedAt: Date | null

  @ApiProperty({ nullable: true })
  returnedAt: Date | null

  @ApiProperty({ nullable: true })
  closedAt: Date | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [ClaimFilingInvoiceResponseDto] })
  invoices: ClaimFilingInvoiceResponseDto[]
}

export class ClaimFilingPageResponseDto {
  @ApiProperty({ type: [ClaimFilingResponseDto] })
  items: ClaimFilingResponseDto[]

  @ApiProperty()
  total: number

  @ApiProperty()
  page: number

  @ApiProperty()
  limit: number
}

export class PrecheckFindingResponseDto {
  @ApiProperty({ enum: PRECHECK_SEVERITIES })
  severity: PrecheckSeverity

  @ApiProperty()
  code: string

  @ApiProperty()
  message: string

  @ApiProperty({ nullable: true, format: 'uuid' })
  invoiceId: string | null
}

export class PrecheckResponseDto {
  @ApiProperty({ format: 'uuid' })
  filingId: string

  @ApiProperty({ description: 'true si no hay hallazgos de severidad error' })
  ready: boolean

  @ApiProperty()
  checkedInvoices: number

  @ApiProperty({ type: [PrecheckFindingResponseDto] })
  findings: PrecheckFindingResponseDto[]
}
