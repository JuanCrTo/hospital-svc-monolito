import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator'

export class ProposeShiftSwapRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Turno propio que se entrega' })
  @IsUUID()
  shiftId: string

  @ApiProperty({ format: 'uuid', description: 'Turno de la otra persona que se recibe a cambio' })
  @IsUUID()
  targetShiftId: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}

export class ShiftSwapDecisionRequestDto {
  @ApiPropertyOptional({ description: 'Nota de la decisión (obligatoria al rechazar)' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note?: string
}
