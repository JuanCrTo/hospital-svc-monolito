import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

export class InvoiceLineRequestDto {
  @ApiProperty({ example: '890201', maxLength: 40, description: 'Código CUPS u otro código interno del servicio' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  serviceCode: string

  @ApiProperty({ example: 'Consulta de primera vez por medicina especializada', maxLength: 255 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  description: string

  @ApiProperty({ example: 1, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(10_000)
  quantity: number

  @ApiProperty({ example: 85000, description: 'Valor unitario antes de impuestos' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  unitPrice: number

  @ApiPropertyOptional({ example: 0, description: 'Descuento absoluto de la línea' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discount?: number

  @ApiPropertyOptional({ example: 0, description: 'Porcentaje de IVA (0-100)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  taxRate?: number
}
