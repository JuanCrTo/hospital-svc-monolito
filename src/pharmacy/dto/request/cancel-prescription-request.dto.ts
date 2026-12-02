import { ApiProperty } from '@nestjs/swagger'
import { IsString, MaxLength, MinLength } from 'class-validator'

export class CancelPrescriptionRequestDto {
  @ApiProperty({ example: 'Cambio de esquema antibiótico por resultado de cultivo', minLength: 10, maxLength: 500 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string
}
