import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator'
import {
  GLOSA_CONCEPT_CODES,
  GLOSA_DECISIONS,
  GLOSA_RESPONSE_CODE_LIST,
  GLOSA_SPECIFIC_CODE_REGEX,
  GLOSA_STATUSES,
  GlosaConceptCode,
  GlosaDecision,
  GlosaResponseCode,
  GlosaStatus,
  PAYER_GLOSA_CONCEPT_CODES
} from '../../constants/claims-audit.constants'

const MONEY = { maxDecimalPlaces: 2 }

export class CreateGlosaRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Factura de la radicación glosada' })
  @IsUUID()
  invoiceId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Línea de factura (omitir para glosa total de la factura)' })
  @IsOptional()
  @IsUUID()
  invoiceLineId?: string

  @ApiProperty({
    enum: PAYER_GLOSA_CONCEPT_CODES,
    description: 'Concepto general: 1 facturación, 2 tarifas, 3 soportes, 4 autorización, 5 cobertura, 6 pertinencia'
  })
  @Type(() => Number)
  @IsIn(PAYER_GLOSA_CONCEPT_CODES)
  conceptCode: GlosaConceptCode

  @ApiProperty({ example: '223', description: 'Código específico del Manual Único (3 dígitos, inicia con el concepto)' })
  @IsString()
  @Matches(GLOSA_SPECIFIC_CODE_REGEX)
  specificCode: string

  @ApiProperty({ example: 150000.5 })
  @IsNumber(MONEY)
  @Min(0.01)
  amount: number

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  payerObservation: string

  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha de notificación de la glosa (por defecto hoy)' })
  @IsOptional()
  @IsDateString()
  notifiedAt?: string
}

export class RespondGlosaRequestDto {
  @ApiProperty({ enum: GLOSA_RESPONSE_CODE_LIST, description: '996 no aceptada/subsanada, 997 aceptada parcial, 998 aceptada total' })
  @IsIn(GLOSA_RESPONSE_CODE_LIST)
  responseCode: GlosaResponseCode

  @ApiProperty({ description: 'Valor aceptado por el prestador' })
  @IsNumber(MONEY)
  @Min(0)
  acceptedAmount: number

  @ApiProperty({ description: 'Valor no aceptado (aceptado + no aceptado = glosado)' })
  @IsNumber(MONEY)
  @Min(0)
  rejectedAmount: number

  @ApiProperty({ maxLength: 4000 })
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  justification: string

  @ApiPropertyOptional({ maxLength: 2000, description: 'Soportes (texto o URLs)' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  supports?: string
}

export class ResolveGlosaRequestDto {
  @ApiProperty({ enum: GLOSA_DECISIONS, description: 'Decisión del pagador sobre la respuesta' })
  @IsIn(GLOSA_DECISIONS)
  decision: GlosaDecision

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string
}

export class ConciliateGlosaRequestDto {
  @ApiProperty({ description: 'Valor reconocido al prestador en conciliación' })
  @IsNumber(MONEY)
  @Min(0)
  recognizedAmount: number

  @ApiProperty({ description: 'Valor aceptado por el prestador (recognized + accepted = glosado)' })
  @IsNumber(MONEY)
  @Min(0)
  acceptedAmount: number

  @ApiProperty({ description: 'Acta de conciliación' })
  @IsString()
  @MinLength(3)
  @MaxLength(20000)
  minutes: string
}

export class CloseGlosaRequestDto {
  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string
}

export class GlosaQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  filingId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string

  @ApiPropertyOptional({ enum: GLOSA_STATUSES })
  @IsOptional()
  @IsIn(GLOSA_STATUSES)
  status?: GlosaStatus

  @ApiPropertyOptional({ enum: GLOSA_CONCEPT_CODES })
  @IsOptional()
  @Type(() => Number)
  @IsIn(GLOSA_CONCEPT_CODES)
  conceptCode?: GlosaConceptCode

  @ApiPropertyOptional({ description: 'Solo glosas abiertas con plazo de respuesta vencido' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overdue?: boolean
}
