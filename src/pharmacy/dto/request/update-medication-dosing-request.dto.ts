import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsNumber, IsString, MaxLength, Min } from 'class-validator'

export class UpdateMedicationDosingRequestDto {
  @ApiProperty({ example: 'mg' }) @IsString() @IsNotEmpty() @MaxLength(20) doseUnit: string
  @ApiProperty({ example: 4000, description: 'Dosis máxima diaria en doseUnit (p. ej. paracetamol 4000 mg)' })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  maxDailyDose: number
}
