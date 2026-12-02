import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator'
import { INVOICE_STATUSES, InvoiceStatus } from '../../constants/billing.constants'

export class InvoiceQueryRequestDto {
  @ApiPropertyOptional({ enum: INVOICE_STATUSES })
  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Creadas desde (ISO)' })
  @IsOptional()
  @IsISO8601()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Creadas hasta (ISO)' })
  @IsOptional()
  @IsISO8601()
  to?: string
}

export class StaffInvoiceQueryRequestDto extends InvoiceQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string
}
