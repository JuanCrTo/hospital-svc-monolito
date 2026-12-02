import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator'

export class DecideAdjustmentRequestDto {
  @ApiProperty({ description: 'true aprueba y aplica la baja; false la rechaza' }) @IsBoolean() approve: boolean
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) note?: string
}
