import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator'

export class CreateCreditNoteRequestDto {
  @ApiPropertyOptional({ example: 20000, description: 'Monto a acreditar; si se omite se acredita todo el saldo pendiente' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number

  @ApiProperty({ example: 'Servicio facturado dos veces por error', minLength: 10, maxLength: 500 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string
}
