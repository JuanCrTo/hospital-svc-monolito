import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength, IsOptional, IsNumber, Min } from 'class-validator'
export class CreateMedicationRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(40) code: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(255) name: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(255) activeIngredient: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) concentration: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(30) unitOfMeasure: string
  @ApiPropertyOptional({ example: 'mg' }) @IsOptional() @IsString() @MaxLength(20) doseUnit?: string
  @ApiPropertyOptional({ example: 4000, description: 'Dosis máxima diaria en doseUnit' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  maxDailyDose?: number
}
