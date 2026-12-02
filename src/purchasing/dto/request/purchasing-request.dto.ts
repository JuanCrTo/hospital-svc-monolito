import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator'
import { ORDER_STATUSES } from '../../constants/purchasing.constants'

export class RequestLineDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Medicamento del catálogo (excluyente con description)' })
  @IsOptional()
  @IsUUID()
  medicationId?: string
  @ApiPropertyOptional({ description: 'Ítem libre (excluyente con medicationId)' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  description?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) unit?: string
  @ApiProperty({ minimum: 1, maximum: 100000 }) @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) notes?: string
}

export class CreatePurchaseRequestDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(1000) justification: string
  @ApiProperty({ type: [RequestLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RequestLineDto)
  lines: RequestLineDto[]
}

export class ReasonDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason: string
}

export class OrderLineDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Línea de la solicitud que se ordena (copia ítem y cantidad si se omiten)' })
  @IsOptional()
  @IsUUID()
  requestLineId?: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() medicationId?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(300) description?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) unit?: string
  @ApiPropertyOptional({ minimum: 1, maximum: 100000 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity?: number
  @ApiProperty({ description: 'Precio unitario (hasta 4 decimales)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1000000)
  unitPrice: number
  @ApiPropertyOptional({ format: 'uuid', description: 'Impuesto configurado por el hospital (sin impuesto si se omite)' })
  @IsOptional()
  @IsUUID()
  taxRateId?: string
}

export class CreatePurchaseOrderDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() supplierId: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() requestId?: string
  @ApiPropertyOptional({ example: '2026-12-15' }) @IsOptional() @IsDateString({ strict: true }) expectedDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string
  @ApiProperty({ type: [OrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  lines: OrderLineDto[]
}

export class DecisionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string
}

export class ReceiptLineDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() orderLineId: string
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity: number
  @ApiPropertyOptional({ description: 'Obligatorio en medicamentos' }) @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lotNumber?: string
  @ApiPropertyOptional({ example: '2028-01-31', description: 'Obligatorio en medicamentos' })
  @IsOptional()
  @IsDateString({ strict: true })
  expiresOn?: string
  @ApiProperty({ description: 'Costo unitario real recibido (hasta 4 decimales)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1000000)
  unitCost: number
}

export class CreateReceiptDto {
  @ApiProperty({ minLength: 8, description: 'Clave de idempotencia: repetir la misma clave devuelve la misma recepción' })
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey: string
  @ApiPropertyOptional({ description: 'Número de remisión / factura del proveedor' }) @IsOptional() @IsString() @MaxLength(100) deliveryNote?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string
  @ApiProperty({ type: [ReceiptLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineDto)
  lines: ReceiptLineDto[]
}

export class UpdateSettingsDto {
  @ApiProperty({ description: 'Órdenes con total MAYOR a este valor exigen un segundo aprobador' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  secondApprovalThreshold: number
}

export class CreateTaxRateDto {
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{1,30}$/) code: string
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name: string
  @ApiProperty({ description: 'Porcentaje 0–100, hasta 4 decimales' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  rate: number
}

export class ListQueryDto {
  @ApiPropertyOptional({ enum: ORDER_STATUSES }) @IsOptional() @IsIn([...ORDER_STATUSES, 'pending', 'ordered']) status?: string
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() supplierId?: string
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) from?: string
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) to?: string
}
