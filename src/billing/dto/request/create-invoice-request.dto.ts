import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator'
import { MAX_INVOICE_LINES } from '../../constants/billing.constants'
import { InvoiceLineRequestDto } from './invoice-line-request.dto'

export class CreateInvoiceRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Cita que origina el cobro' })
  @IsOptional()
  @IsUUID()
  appointmentId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Cobertura (EPS/aseguradora) del paciente aplicada' })
  @IsOptional()
  @IsUUID()
  insuranceCoverageId?: string

  @ApiPropertyOptional({ example: '2026-12-15', description: 'Fecha de vencimiento (por defecto +30 días al emitir)' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueDate?: string

  @ApiPropertyOptional({ example: 'Copago según plan', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string

  @ApiProperty({ type: [InvoiceLineRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INVOICE_LINES)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineRequestDto)
  lines: InvoiceLineRequestDto[]
}
