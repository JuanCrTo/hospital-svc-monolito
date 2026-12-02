import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger'
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min
} from 'class-validator'
import {
  AGREEMENT_MODALITIES,
  AGREEMENT_REGIMES,
  AgreementModality,
  AgreementRegime,
  TARIFF_MANUALS,
  TariffManual
} from '../../constants/agreement.constants'

export class CreateAgreementRequestDto {
  @ApiProperty({ maxLength: 40, example: 'CONV-EPS-2026-01', description: 'Número/código interno (único por tenant)' })
  @Matches(/^[A-Za-z0-9._/-]{1,40}$/, { message: 'code must be alphanumeric (._/- allowed), max 40' })
  code: string

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  payerId: string

  @ApiProperty({ enum: AGREEMENT_MODALITIES })
  @IsIn(AGREEMENT_MODALITIES)
  modality: AgreementModality

  @ApiProperty({ enum: AGREEMENT_REGIMES })
  @IsIn(AGREEMENT_REGIMES)
  regime: AgreementRegime

  @ApiProperty({ example: '2026-01-01' })
  @IsDateString()
  validFrom: string

  @ApiProperty({ example: '2026-12-31' })
  @IsDateString()
  validTo: string

  @ApiProperty({ enum: TARIFF_MANUALS })
  @IsIn(TARIFF_MANUALS)
  baseManual: TariffManual

  @ApiPropertyOptional({ example: -10, description: 'Ajuste % sobre el manual (+/-)', default: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-100)
  @Max(1000)
  manualAdjustmentPercent?: number

  @ApiPropertyOptional({ description: 'Valor / techo del contrato' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  ceilingValue?: number

  @ApiPropertyOptional({ description: 'Población asignada (capitación)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  assignedPopulation?: number

  @ApiPropertyOptional({ description: 'Valor UPC / per cápita' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  capitationValue?: number

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermDays?: number

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresPriorAuthorization?: boolean

  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'Sedes donde aplica; vacío = todas' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  facilityIds?: string[]

  @ApiPropertyOptional({ maxLength: 500, description: 'Documento soporte (texto o URL)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  supportDocument?: string

  @ApiPropertyOptional({ maxLength: 4000 })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string
}

/** Edición: no cambia pagador ni código. */
export class UpdateAgreementRequestDto extends PartialType(OmitType(CreateAgreementRequestDto, ['payerId', 'code'] as const)) {}

export class AgreementStatusActionRequestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}
