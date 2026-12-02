import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsInt, IsNumber, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator'

/** Entrada de mercancía: crea el lote (o suma al mismo lote si ya existe con el mismo vencimiento). */
export class CreateLotRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') medicationId: string
  @ApiProperty({ example: 'L2026-0412' }) @IsString() @IsNotEmpty() @MaxLength(80) lotNumber: string
  @ApiProperty({ example: '2027-06-30', description: 'Debe ser posterior a hoy (no se reciben lotes vencidos)' }) @IsDateString() expiresOn: string
  @ApiProperty({ example: 100 }) @IsInt() @Min(1) quantity: number
  @ApiProperty({ example: 850.5, description: 'Costo unitario de compra (0 para donaciones)' }) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) unitCost: number
  @ApiPropertyOptional({ maxLength: 500, example: 'Factura proveedor 4512' }) @IsOptional() @IsString() @MaxLength(500) reason?: string
}
