import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
export class MedicationResponseDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiProperty() activeIngredient: string
  @ApiProperty() concentration: string
  @ApiProperty() unitOfMeasure: string
  @ApiProperty() status: string
  @ApiProperty() createdAt: Date
  @ApiPropertyOptional({ nullable: true }) doseUnit: string | null
  @ApiPropertyOptional({ nullable: true }) maxDailyDose: number | null
}
