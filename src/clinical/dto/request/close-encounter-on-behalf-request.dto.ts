import { ApiProperty } from '@nestjs/swagger'
import { IsString, MaxLength, MinLength } from 'class-validator'

export class CloseEncounterOnBehalfRequestDto {
  @ApiProperty({ example: 'Profesional retirado de la institución; cierre administrativo autorizado por dirección médica', minLength: 15 })
  @IsString()
  @MinLength(15)
  @MaxLength(500)
  reason: string
}
