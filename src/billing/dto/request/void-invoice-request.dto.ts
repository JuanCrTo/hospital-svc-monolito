import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

export class VoidInvoiceRequestDto {
  @ApiProperty({ example: 'Factura emitida con datos del paciente incorrectos', maxLength: 500 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string
}
