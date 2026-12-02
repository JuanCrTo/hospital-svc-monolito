import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator'
import {
  DELIVERY_DECISIONS,
  MEDICATION_REQUEST_REASON_MIN,
  MEDICATION_REQUEST_STATUSES,
  MEDICATION_REQUEST_TEXT_MAX,
  MEDICATION_REQUEST_TYPES,
  MedicationRequestStatus,
  MedicationRequestType,
  RENEWAL_DECISIONS
} from '../../constants/medication-request.constants'

export class CreateMedicationRequestRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  prescriptionId: string

  @ApiProperty({ enum: MEDICATION_REQUEST_TYPES })
  @IsIn(MEDICATION_REQUEST_TYPES)
  type: MedicationRequestType

  @ApiPropertyOptional({ maxLength: MEDICATION_REQUEST_TEXT_MAX, example: 'Se me acaba el tratamiento la próxima semana' })
  @IsOptional()
  @IsString()
  @MaxLength(MEDICATION_REQUEST_TEXT_MAX)
  note?: string
}

export class MedicationRequestQueryRequestDto {
  @ApiPropertyOptional({ enum: MEDICATION_REQUEST_STATUSES })
  @IsOptional()
  @IsIn(MEDICATION_REQUEST_STATUSES)
  status?: MedicationRequestStatus

  @ApiPropertyOptional({ enum: MEDICATION_REQUEST_TYPES })
  @IsOptional()
  @IsIn(MEDICATION_REQUEST_TYPES)
  type?: MedicationRequestType
}

class DecisionReasonDto {
  @ApiProperty({
    minLength: MEDICATION_REQUEST_REASON_MIN,
    maxLength: MEDICATION_REQUEST_TEXT_MAX,
    example: 'Control vigente; se renueva en consulta'
  })
  @IsString()
  @MinLength(MEDICATION_REQUEST_REASON_MIN)
  @MaxLength(MEDICATION_REQUEST_TEXT_MAX)
  reason: string
}

export class RenewalDecisionRequestDto extends DecisionReasonDto {
  @ApiProperty({ enum: RENEWAL_DECISIONS })
  @IsIn(RENEWAL_DECISIONS)
  decision: (typeof RENEWAL_DECISIONS)[number]
}

export class DeliveryDecisionRequestDto extends DecisionReasonDto {
  @ApiProperty({ enum: DELIVERY_DECISIONS })
  @IsIn(DELIVERY_DECISIONS)
  decision: (typeof DELIVERY_DECISIONS)[number]
}
