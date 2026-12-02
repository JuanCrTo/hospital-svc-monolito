import { ApiProperty } from '@nestjs/swagger'
import { IsString, MaxLength, MinLength } from 'class-validator'

export class VoidPatientDocumentRequestDto {
  @ApiProperty({ minLength: 5, maxLength: 500, example: 'Se cargó en el paciente equivocado' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string
}
