import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength
} from 'class-validator'
import { CLAIM_FILING_STATUSES, CLAIMS_MAX_PAGE_SIZE, ClaimFilingStatus } from '../../constants/claims-audit.constants'

export class AddFilingInvoicesRequestDto {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Facturas emitidas a incluir' })
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  invoiceIds: string[]
}

export class CreateClaimFilingRequestDto extends AddFilingInvoicesRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Pagador (EPS / aseguradora)' })
  @IsUUID()
  payerId: string

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string
}

export class FileClaimFilingRequestDto {
  @ApiProperty({ maxLength: 60, description: 'Número de radicado asignado por el pagador' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  payerFilingNumber: string

  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha de radicación (por defecto hoy)' })
  @IsOptional()
  @IsDateString()
  filingDate?: string
}

export class ReturnClaimFilingRequestDto {
  @ApiProperty({ maxLength: 1000, description: 'Causal de devolución (concepto 8 del Manual)' })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason: string
}

export class ClaimFilingQueryRequestDto {
  @ApiPropertyOptional({ enum: CLAIM_FILING_STATUSES })
  @IsOptional()
  @IsIn(CLAIM_FILING_STATUSES)
  status?: ClaimFilingStatus

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  payerId?: string

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Creadas desde (inclusive)' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Creadas hasta (inclusive)' })
  @IsOptional()
  @IsDateString()
  to?: string

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number

  @ApiPropertyOptional({ minimum: 1, maximum: CLAIMS_MAX_PAGE_SIZE, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CLAIMS_MAX_PAGE_SIZE)
  limit?: number
}
