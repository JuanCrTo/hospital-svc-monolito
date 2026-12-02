import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { REFERRAL_PRIORITIES, REFERRAL_STATUSES, REFERRAL_TYPES } from '../../constants/referral.constants'

export class CounterReferenceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  findings: string

  @ApiProperty()
  conduct: string

  @ApiProperty({ nullable: true })
  recommendations: string | null

  @ApiProperty()
  respondedAt: Date

  @ApiProperty()
  professionalName: string

  @ApiProperty({ nullable: true })
  professionalRegistration: string | null
}

export class ReferralResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'REM-2026-000001' })
  number: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ format: 'uuid' })
  encounterId: string

  @ApiProperty({ enum: REFERRAL_TYPES })
  type: string

  @ApiProperty({ enum: REFERRAL_PRIORITIES })
  priority: string

  @ApiProperty({ enum: REFERRAL_STATUSES })
  status: string

  @ApiProperty()
  reason: string

  @ApiProperty()
  clinicalSummary: string

  @ApiProperty()
  diagnosisCode: string

  @ApiProperty({ nullable: true })
  diagnosisDescription: string | null

  @ApiProperty()
  requestedService: string

  @ApiProperty({ format: 'uuid', nullable: true })
  targetSpecialtyId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  targetFacilityId: string | null

  @ApiProperty({ nullable: true })
  externalInstitutionName: string | null

  @ApiProperty({ nullable: true })
  externalRepsCode: string | null

  @ApiProperty({ nullable: true })
  externalCity: string | null

  @ApiProperty({ nullable: true })
  sentAt: Date | null

  @ApiProperty({ nullable: true })
  acceptedAt: Date | null

  @ApiProperty({ nullable: true })
  rejectedAt: Date | null

  @ApiProperty({ nullable: true })
  rejectionReason: string | null

  @ApiProperty({ nullable: true })
  attendedAt: Date | null

  @ApiProperty({ nullable: true })
  closedAt: Date | null

  @ApiProperty({ nullable: true })
  cancelledAt: Date | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date

  @ApiPropertyOptional({ type: CounterReferenceResponseDto, nullable: true })
  counterReference?: CounterReferenceResponseDto | null

  // Datos internos (no se exponen en el portal)
  @ApiPropertyOptional({ format: 'uuid' })
  referredBy?: string

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  decidedBy?: string | null

  @ApiPropertyOptional({ nullable: true })
  decisionNotes?: string | null

  @ApiPropertyOptional({ nullable: true })
  cancellationReason?: string | null

  @ApiPropertyOptional({ type: [String], enum: REFERRAL_STATUSES, description: 'Transiciones válidas desde el estado actual' })
  allowedTransitions?: string[]
}
