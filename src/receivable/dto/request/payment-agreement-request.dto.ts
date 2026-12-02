import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min
} from 'class-validator'
import {
  AGREEMENT_FREQUENCIES,
  AGREEMENT_MAX_INSTALLMENTS,
  AGREEMENT_STATUSES,
  AgreementFrequency,
  AgreementStatus,
  DEBTOR_TYPES,
  DebtorType
} from '../../constants/receivable.constants'

export class CreatePaymentAgreementRequestDto {
  @ApiProperty({ enum: DEBTOR_TYPES })
  @IsIn(DEBTOR_TYPES)
  debtorType: DebtorType

  @ApiProperty({ format: 'uuid', description: 'Id del pagador o del paciente' })
  @IsUUID()
  debtorId: string

  @ApiProperty({ type: [String], format: 'uuid', description: 'Facturas abiertas del deudor que entran al acuerdo' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  invoiceIds: string[]

  @ApiProperty({ example: 6 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(AGREEMENT_MAX_INSTALLMENTS)
  installmentsCount: number

  @ApiProperty({ example: '2026-12-15' })
  @IsISO8601({ strict: true })
  firstDueDate: string

  @ApiPropertyOptional({ enum: AGREEMENT_FREQUENCIES, default: 'monthly' })
  @IsOptional()
  @IsIn(AGREEMENT_FREQUENCIES)
  frequency?: AgreementFrequency

  @ApiPropertyOptional({ example: 'Acuerdo firmado con el área financiera del pagador' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string
}

export class PaymentAgreementQueryRequestDto {
  @ApiPropertyOptional({ enum: AGREEMENT_STATUSES })
  @IsOptional()
  @IsIn(AGREEMENT_STATUSES)
  status?: AgreementStatus

  @ApiPropertyOptional({ enum: DEBTOR_TYPES })
  @IsOptional()
  @IsIn(DEBTOR_TYPES)
  debtorType?: DebtorType

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  debtorId?: string
}

export class PayInstallmentRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Pago aprobado (registrado en facturación) que cubre la cuota' })
  @IsUUID()
  paymentId: string
}

export class CancelPaymentAgreementRequestDto {
  @ApiProperty({ example: 'El deudor canceló la totalidad por otro medio' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string
}
