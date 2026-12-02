import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  MEDICATION_REQUEST_STATUSES,
  MEDICATION_REQUEST_TYPES,
  MedicationRequestStatus,
  MedicationRequestType
} from '../../constants/medication-request.constants'

export class MedicationRequestResponseDto {
  @ApiProperty() id: string
  @ApiProperty() prescriptionId: string
  @ApiProperty() facilityId: string
  @ApiProperty({ enum: MEDICATION_REQUEST_TYPES }) type: MedicationRequestType
  @ApiProperty({ enum: MEDICATION_REQUEST_STATUSES }) status: MedicationRequestStatus
  @ApiPropertyOptional({ nullable: true }) patientNote: string | null
  @ApiProperty() createdAt: Date
  @ApiPropertyOptional({ nullable: true }) resolvedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) resolutionReason: string | null
  @ApiProperty({ nullable: true }) prescriptionDate: Date | null
  @ApiProperty({ type: [String] }) medications: string[]
}

/** Vista del personal: añade el paciente, el estado de la fórmula y quién resolvió. */
export class StaffMedicationRequestResponseDto extends MedicationRequestResponseDto {
  @ApiProperty() patientId: string
  @ApiProperty() patientName: string
  @ApiProperty() patientIdentification: string
  @ApiProperty({ nullable: true }) prescriptionStatus: string | null
  @ApiPropertyOptional({ nullable: true }) resolvedBy: string | null
}

export class MedicationRequestWindowsResponseDto {
  @ApiProperty({ description: 'Días desde la emisión en que se acepta pedir la entrega de una fórmula activa' })
  deliveryWindowDays!: number

  @ApiProperty({ description: 'Días desde la emisión en que se acepta pedir la renovación de una fórmula no anulada' })
  renewalWindowDays!: number
}
