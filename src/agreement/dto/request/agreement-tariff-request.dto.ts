import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested
} from 'class-validator'
import { TARIFF_CODE_SYSTEMS, TARIFF_SERVICE_TYPES, TariffCodeSystem, TariffServiceType } from '../../constants/agreement.constants'

export class AgreementTariffLineRequestDto {
  @ApiProperty({ maxLength: 40, example: '890201' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  serviceCode: string

  @ApiProperty({ enum: TARIFF_CODE_SYSTEMS })
  @IsIn(TARIFF_CODE_SYSTEMS)
  codeSystem: TariffCodeSystem

  @ApiProperty({ maxLength: 300 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  description: string

  @ApiProperty({ enum: TARIFF_SERVICE_TYPES })
  @IsIn(TARIFF_SERVICE_TYPES)
  serviceType: TariffServiceType

  @ApiPropertyOptional({ description: 'Valor fijo pactado (excluyente con manualPercent)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  agreedValue?: number

  @ApiPropertyOptional({ description: '% del valor del manual base (p. ej. 90). Excluyente con agreedValue' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  manualPercent?: number

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresAuthorization?: boolean

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  maxQuantity?: number
}

export class UpsertAgreementTariffsRequestDto {
  @ApiProperty({ type: [AgreementTariffLineRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => AgreementTariffLineRequestDto)
  lines: AgreementTariffLineRequestDto[]

  @ApiPropertyOptional({ default: false, description: 'Reemplaza todas las tarifas existentes' })
  @IsOptional()
  @IsBoolean()
  replace?: boolean
}
