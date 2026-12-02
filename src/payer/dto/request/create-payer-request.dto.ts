import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min } from 'class-validator'
import { PAYER_REGIMES, PAYER_TYPES, PayerRegime, PayerType } from '../../constants/payer.constants'

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)

export class CreatePayerRequestDto {
  @ApiProperty({ example: 'EPS037', description: 'Código único por tenant (se guarda en mayúsculas)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'code must be 2-20 chars: A-Z, 0-9, _ or -' })
  code: string

  @ApiProperty({ example: '900156264', description: 'NIT sin DV (se aceptan puntos y "-DV")' })
  @Transform(trim)
  @IsString()
  @Matches(/^[\d.\s]{6,20}(-\d)?$/, { message: 'nit must contain only digits' })
  nit: string

  @ApiPropertyOptional({ example: '2', description: 'Dígito de verificación DIAN; si se envía se valida' })
  @IsOptional()
  @Matches(/^\d$/)
  verificationDigit?: string

  @ApiProperty({ example: 'Nueva EPS S.A.' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string

  @ApiProperty({ enum: PAYER_TYPES })
  @IsIn(PAYER_TYPES)
  type: PayerType

  @ApiPropertyOptional({ enum: PAYER_REGIMES })
  @IsOptional()
  @IsIn(PAYER_REGIMES)
  regime?: PayerRegime

  @ApiPropertyOptional({ example: 'EPS037' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  habilitationCode?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string

  @ApiPropertyOptional({ example: 'Bogotá D.C.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string

  @ApiPropertyOptional({ example: 'radicacion@eps.com.co', description: 'Correo de radicación de facturas' })
  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  filingEmail?: string

  @ApiPropertyOptional({ example: 'https://portal.eps.com.co' })
  @IsOptional()
  @IsUrl()
  @MaxLength(250)
  websiteUrl?: string

  @ApiPropertyOptional({ example: 30, description: 'Plazo de pago por defecto en días' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermDays?: number

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string
}

export class UpdatePayerRequestDto extends PartialType(CreatePayerRequestDto) {}
