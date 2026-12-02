import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  PROCEDURE_ANESTHESIA_TYPES,
  PROCEDURE_LATERALITIES,
  PROCEDURE_PRIORITIES,
  PROCEDURE_STATUSES,
  PROCEDURE_TYPES
} from '../../constants/procedure.constants'

export class ProcedureAddendumResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  authorId: string

  @ApiProperty()
  content: string

  @ApiProperty()
  createdAt: Date
}

export class ProcedureConsentResponseDto {
  @ApiProperty()
  required: boolean

  @ApiProperty()
  signed: boolean

  @ApiProperty({ nullable: true })
  signedBy: string | null

  @ApiProperty({ nullable: true })
  signerRelationship: string | null

  @ApiProperty({ nullable: true })
  signedAt: Date | null

  @ApiProperty({ nullable: true, format: 'uuid' })
  documentId: string | null
}

export class ProcedureReportResponseDto {
  @ApiProperty({ nullable: true })
  startedAt: Date | null

  @ApiProperty({ nullable: true })
  endedAt: Date | null

  @ApiProperty({ nullable: true, format: 'uuid' })
  performedBy: string | null

  @ApiProperty({ nullable: true })
  assistants: string | null

  @ApiProperty({ nullable: true, enum: PROCEDURE_ANESTHESIA_TYPES })
  anesthesiaType: string | null

  @ApiProperty({ nullable: true })
  technique: string | null

  @ApiProperty({ nullable: true })
  findings: string | null

  @ApiProperty({ nullable: true })
  complications: string | null

  @ApiProperty({ nullable: true })
  pathologySamplesSent: boolean | null
}

export class ProcedureResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ format: 'uuid' })
  encounterId: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid' })
  requestedBy: string

  @ApiProperty()
  cupsCode: string

  @ApiProperty()
  name: string

  @ApiProperty({ enum: PROCEDURE_TYPES })
  procedureType: string

  @ApiProperty({ enum: PROCEDURE_LATERALITIES })
  laterality: string

  @ApiProperty({ nullable: true })
  anatomicSite: string | null

  @ApiProperty({ enum: PROCEDURE_PRIORITIES })
  priority: string

  @ApiProperty()
  indication: string

  @ApiProperty({ nullable: true })
  diagnosisCode: string | null

  @ApiProperty({ nullable: true })
  diagnosisDescription: string | null

  @ApiProperty({ enum: PROCEDURE_STATUSES })
  status: string

  @ApiProperty()
  requestedAt: Date

  @ApiProperty({ nullable: true })
  scheduledAt: Date | null

  @ApiProperty({ nullable: true })
  location: string | null

  @ApiProperty({ nullable: true, format: 'uuid' })
  responsibleProfessionalId: string | null

  @ApiProperty({ type: ProcedureConsentResponseDto })
  consent: ProcedureConsentResponseDto

  @ApiProperty({ type: ProcedureReportResponseDto })
  report: ProcedureReportResponseDto

  @ApiProperty({ nullable: true })
  suspensionReason: string | null

  @ApiProperty({ nullable: true })
  cancelledAt: Date | null

  @ApiProperty({ nullable: true })
  cancelReason: string | null

  @ApiPropertyOptional({ type: [ProcedureAddendumResponseDto] })
  addenda?: ProcedureAddendumResponseDto[]

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date
}

/** Vista para el portal del paciente (sin datos internos de gestión). */
export class PortalProcedureResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  cupsCode: string

  @ApiProperty()
  name: string

  @ApiProperty({ enum: PROCEDURE_TYPES })
  procedureType: string

  @ApiProperty({ enum: PROCEDURE_LATERALITIES })
  laterality: string

  @ApiProperty({ nullable: true })
  anatomicSite: string | null

  @ApiProperty({ enum: PROCEDURE_STATUSES })
  status: string

  @ApiProperty()
  requestedAt: Date

  @ApiProperty({ nullable: true })
  scheduledAt: Date | null

  @ApiProperty({ nullable: true })
  location: string | null

  @ApiProperty()
  consentRequired: boolean

  @ApiProperty()
  consentSigned: boolean

  @ApiProperty({ nullable: true })
  performedAt: Date | null

  @ApiProperty({ nullable: true })
  findings: string | null

  @ApiProperty({ type: [ProcedureAddendumResponseDto] })
  addenda: ProcedureAddendumResponseDto[]
}
