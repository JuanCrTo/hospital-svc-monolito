import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { BED_ISOLATION_TYPES, BED_STATUSES } from '../../constants/bed.constants'
export class BedResponseDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() ward: string
  @ApiProperty({ enum: BED_STATUSES }) status: string
  @ApiPropertyOptional({ enum: BED_ISOLATION_TYPES, nullable: true }) isolationType?: string | null
  @ApiPropertyOptional({ nullable: true }) statusReason?: string | null
  @ApiPropertyOptional() statusChangedAt?: Date
}
export class BedStatusHistoryResponseDto {
  @ApiPropertyOptional({ nullable: true }) fromStatus: string | null
  @ApiProperty() toStatus: string
  @ApiPropertyOptional({ nullable: true }) isolationType: string | null
  @ApiPropertyOptional({ nullable: true }) reason: string | null
  @ApiPropertyOptional({ nullable: true }) changedBy: string | null
  @ApiProperty() changedAt: Date
}
export class AdmissionResponseDto {
  @ApiProperty() id: string
  @ApiProperty() patientId: string
  @ApiProperty() encounterId: string
  @ApiProperty() status: string
  @ApiProperty() admittedAt: Date
}
/** Censo de la sede: ingreso activo con paciente y cama actual. */
export class AdmissionCensusResponseDto extends AdmissionResponseDto {
  @ApiProperty() patientName: string
  @ApiPropertyOptional({ nullable: true }) bedId: string | null
  @ApiPropertyOptional({ nullable: true }) bedCode: string | null
  @ApiPropertyOptional({ nullable: true }) ward: string | null
}
export class NursingNoteAmendmentResponseDto {
  @ApiProperty() id: string
  @ApiProperty() nursingNoteId: string
  @ApiProperty() authorUserId: string
  @ApiProperty() content: string
  @ApiProperty() reason: string
  @ApiProperty() createdAt: Date
}
