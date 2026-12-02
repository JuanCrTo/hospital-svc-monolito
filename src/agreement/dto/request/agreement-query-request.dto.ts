import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'
import {
  AGREEMENT_EFFECTIVE_STATUSES,
  AGREEMENT_MODALITIES,
  AGREEMENT_REGIMES,
  AgreementEffectiveStatus,
  AgreementModality,
  AgreementRegime
} from '../../constants/agreement.constants'

export class AgreementQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  payerId?: string

  @ApiPropertyOptional({ enum: AGREEMENT_MODALITIES })
  @IsOptional()
  @IsIn(AGREEMENT_MODALITIES)
  modality?: AgreementModality

  @ApiPropertyOptional({ enum: AGREEMENT_REGIMES })
  @IsOptional()
  @IsIn(AGREEMENT_REGIMES)
  regime?: AgreementRegime

  @ApiPropertyOptional({ enum: AGREEMENT_EFFECTIVE_STATUSES })
  @IsOptional()
  @IsIn(AGREEMENT_EFFECTIVE_STATUSES)
  status?: AgreementEffectiveStatus

  @ApiPropertyOptional({ description: 'Busca por código o nombre' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number
}

export class AgreementQuoteQueryRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  payerId: string

  @ApiProperty({ example: '890201', description: 'Código CUPS/CUM/interno' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  serviceCode: string

  @ApiPropertyOptional({ example: '2026-11-14', description: 'Fecha de prestación (por defecto hoy)' })
  @IsOptional()
  @IsDateString()
  date?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede de prestación (por defecto la del contexto)' })
  @IsOptional()
  @IsUUID()
  facilityId?: string
}

export class AgreementExpiringQueryRequestDto {
  @ApiPropertyOptional({ default: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(730)
  days?: number
}

export class AgreementConsumptionQueryRequestDto {
  @ApiPropertyOptional({ description: 'Valor facturado a comparar con el techo (temporal hasta integrar facturación)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  billedValue?: number
}
