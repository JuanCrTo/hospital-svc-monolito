import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, NotEquals } from 'class-validator'
import { MANUAL_MOVEMENT_TYPES, ManualMovementType, STOCK_ADJUSTMENT_REASONS, StockAdjustmentReason } from '../../constants/inventory.constants'

/** Movimiento manual sobre un lote EXISTENTE (los lotes nuevos se crean con POST /pharmacy/inventory/lots). */
export class CreateStockMovementRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Lote existente' }) @IsUUID('4') inventoryItemId: string
  @ApiProperty({ enum: MANUAL_MOVEMENT_TYPES, description: 'receipt = entrada (cantidad > 0); adjustment = ajuste con motivo (+/-)' })
  @IsIn(MANUAL_MOVEMENT_TYPES)
  movementType: ManualMovementType
  @ApiProperty({ description: 'Positiva para entrada; en ajustes, negativa para bajas' }) @IsInt() @NotEquals(0) quantity: number
  @ApiPropertyOptional({ enum: STOCK_ADJUSTMENT_REASONS, description: 'Obligatorio en ajustes' })
  @IsOptional()
  @IsIn(STOCK_ADJUSTMENT_REASONS)
  reasonCode?: StockAdjustmentReason
  @ApiProperty({ maxLength: 500 }) @IsString() @IsNotEmpty() @MaxLength(500) reason: string
  @ApiPropertyOptional({ description: 'Costo unitario de una entrada (si se omite, el vigente del lote)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  unitCost?: number
}
