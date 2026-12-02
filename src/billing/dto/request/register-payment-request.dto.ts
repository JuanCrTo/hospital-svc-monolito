import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { PAYMENT_METHODS, PaymentMethod } from '../../constants/billing.constants'

/** Pago registrado en ventanilla por el personal (efectivo, datáfono, transferencia...). */
export class RegisterPaymentRequestDto {
  @ApiPropertyOptional({ example: 50000, description: 'Monto; si se omite se paga el saldo completo' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number

  @ApiProperty({ enum: PAYMENT_METHODS, example: 'cash' })
  @IsIn(PAYMENT_METHODS)
  method: PaymentMethod

  @ApiPropertyOptional({ example: 'VOUCHER-000123', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string
}
