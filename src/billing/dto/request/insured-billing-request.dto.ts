import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator'

export const COVERAGE_REGIMES = ['contributivo', 'subsidiado', 'especial', 'voluntario'] as const
export const AFFILIATE_TYPES = ['cotizante', 'beneficiario', 'adicional'] as const
export const INCOME_LEVELS = ['A', 'B', 'C', '1', '2', '3'] as const
export const COPAY_KINDS = ['cuota_moderadora', 'copago', 'exento'] as const

export class InsuredInvoiceLineRequestDto {
  @ApiProperty({ example: '890201', description: 'Código del servicio (CUPS/CUM) tal como está en el convenio' })
  @IsString()
  @MaxLength(40)
  serviceCode: string

  @ApiPropertyOptional({ maxLength: 255 }) @IsOptional() @IsString() @MaxLength(255) description?: string
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) quantity: number

  @ApiPropertyOptional({ description: 'Solo si se factura distinto al precio pactado (exige priceOverrideReason)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number

  @ApiPropertyOptional({ minLength: 15, maxLength: 500 }) @IsOptional() @IsString() @MinLength(15) @MaxLength(500) priceOverrideReason?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Obligatoria si el convenio o la tarifa exigen autorización previa' })
  @IsOptional()
  @IsUUID('4')
  authorizationId?: string
}

export class CreateInsuredInvoiceRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') patientId: string
  @ApiProperty({ format: 'uuid', description: 'Cobertura activa del paciente, vinculada a un pagador con convenio vigente' })
  @IsUUID('4')
  insuranceCoverageId: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID('4') appointmentId?: string
  @ApiProperty({ type: [InsuredInvoiceLineRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InsuredInvoiceLineRequestDto)
  lines: InsuredInvoiceLineRequestDto[]
}

export class CoverageAffiliationRequestDto {
  @ApiProperty({ enum: COVERAGE_REGIMES }) @IsIn(COVERAGE_REGIMES) regime: (typeof COVERAGE_REGIMES)[number]
  @ApiPropertyOptional({ enum: AFFILIATE_TYPES }) @IsOptional() @IsIn(AFFILIATE_TYPES) affiliateType?: (typeof AFFILIATE_TYPES)[number]
  @ApiPropertyOptional({ enum: INCOME_LEVELS, description: 'Rango salarial (A/B/C) o nivel (1/2/3)' })
  @IsOptional()
  @IsIn(INCOME_LEVELS)
  incomeLevel?: (typeof INCOME_LEVELS)[number]
}

export class CreateCopayRuleRequestDto {
  @ApiProperty({ enum: COVERAGE_REGIMES }) @IsIn(COVERAGE_REGIMES) regime: string
  @ApiPropertyOptional({ enum: AFFILIATE_TYPES }) @IsOptional() @IsIn(AFFILIATE_TYPES) affiliateType?: string
  @ApiPropertyOptional({ enum: INCOME_LEVELS }) @IsOptional() @IsIn(INCOME_LEVELS) incomeLevel?: string
  @ApiPropertyOptional({ example: 'consulta', description: 'Tipo de servicio de la tarifa; vacío = cualquiera' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  serviceType?: string
  @ApiProperty({ enum: COPAY_KINDS }) @IsIn(COPAY_KINDS) kind: (typeof COPAY_KINDS)[number]
  @ApiPropertyOptional({ example: 4900, description: 'Cuota moderadora (valor fijo por servicio)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  fixedAmount?: number
  @ApiPropertyOptional({ example: 11.5, description: 'Copago (% del valor del servicio)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  percent?: number
  @ApiPropertyOptional({ description: 'Tope del copago por atención' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) maxPerEvent?: number
  @ApiPropertyOptional({ default: 100 }) @IsOptional() @IsInt() @Min(0) priority?: number
  @ApiProperty({ example: '2026-01-01' }) @IsDateString() validFrom: string
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string
}
