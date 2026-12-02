import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { PORTAL_PAYMENT_METHODS, PortalPaymentMethod } from '../../constants/billing.constants'

/** Pago en línea del paciente. Los datos de la tarjeta se tokenizan en el frontend con la pasarela. */
export class PortalPaymentRequestDto {
  @ApiPropertyOptional({ example: 50000, description: 'Monto; si se omite se paga el saldo completo' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number

  @ApiProperty({ enum: PORTAL_PAYMENT_METHODS, example: 'card' })
  @IsIn(PORTAL_PAYMENT_METHODS)
  method: PortalPaymentMethod

  @ApiProperty({ example: 'tok_test_visa_4242', description: 'Token de la pasarela. Use "tok_declined" para simular un rechazo' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  paymentToken: string
}
