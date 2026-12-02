import { ApiProperty } from '@nestjs/swagger'
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator'

export class AllergyCheckRequestDto {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Medicamentos a verificar contra las alergias del paciente' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  medicationIds: string[]
}
