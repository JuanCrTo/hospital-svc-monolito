import { ApiProperty } from '@nestjs/swagger'

export class PortalHistoryAllergyDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'Penicilina' })
  substance: string

  @ApiProperty({ example: 'allergy', enum: ['allergy', 'intolerance'] })
  type: string

  @ApiProperty({ example: 'medication' })
  category: string

  @ApiProperty({ example: 'high' })
  criticality: string

  @ApiProperty({ nullable: true, type: String, example: 'severe' })
  reactionSeverity: string | null

  @ApiProperty({ type: [String] })
  manifestations: string[]

  @ApiProperty({ example: 'confirmed', enum: ['unconfirmed', 'confirmed'] })
  verificationStatus: string

  @ApiProperty({ nullable: true, type: String, description: 'Fecha de inicio (YYYY-MM-DD)' })
  onsetDate: string | null
}

export class PortalHistoryDiagnosisDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'J45.9', description: 'Código CIE-10' })
  code: string

  @ApiProperty({ example: 'Asma, no especificada' })
  description: string

  @ApiProperty({ enum: ['primary', 'secondary'], description: 'primary = principal; secondary = relacionado' })
  type: string

  @ApiProperty()
  diagnosedAt: string
}

export class PortalHistoryDischargeNoteDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ description: 'Texto de la nota de egreso / epicrisis (versión vigente)' })
  content: string

  @ApiProperty()
  createdAt: string
}

export class PortalHistoryDocumentDto {
  @ApiProperty({ format: 'uuid', description: 'Descargable en /portal/documents/:id/download' })
  id: string

  @ApiProperty({ enum: ['disability_certificate', 'discharge_summary'] })
  category: string

  @ApiProperty()
  title: string

  @ApiProperty({ nullable: true, type: String })
  description: string | null

  @ApiProperty()
  originalName: string

  @ApiProperty()
  createdAt: string
}

export class PortalHistoryEncounterDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  openedAt: string

  @ApiProperty({ nullable: true, type: String })
  closedAt: string | null

  @ApiProperty({ example: 'closed' })
  status: string

  @ApiProperty({ nullable: true, type: String })
  reason: string | null

  @ApiProperty({ nullable: true, type: String, description: 'Profesional (nombre del directorio)' })
  providerName: string | null

  @ApiProperty({ nullable: true, type: String })
  facilityName: string | null

  @ApiProperty({ type: [PortalHistoryDiagnosisDto] })
  diagnoses: PortalHistoryDiagnosisDto[]

  @ApiProperty({ type: [PortalHistoryDischargeNoteDto] })
  dischargeNotes: PortalHistoryDischargeNoteDto[]

  @ApiProperty({ type: [PortalHistoryDocumentDto], description: 'Incapacidades emitidas en la atención' })
  disabilityCertificates: PortalHistoryDocumentDto[]

  @ApiProperty({ type: [PortalHistoryDocumentDto], description: 'Epicrisis cargadas como documento' })
  dischargeSummaries: PortalHistoryDocumentDto[]
}

/** «Mi historia clínica»: resumen de solo lectura para el paciente de la sesión. */
export class PortalClinicalHistoryResponseDto {
  @ApiProperty({
    description: 'Aviso genérico, siempre presente: parte de la historia (confidencial) solo se entrega por solicitud en el hospital'
  })
  restrictedNotice: string

  @ApiProperty({ description: 'Hay un registro vigente de «Sin alergias conocidas»' })
  noKnownAllergies: boolean

  @ApiProperty({ type: [PortalHistoryAllergyDto], description: 'Alergias vigentes (activas y no refutadas)' })
  allergies: PortalHistoryAllergyDto[]

  @ApiProperty({ type: [PortalHistoryEncounterDto], description: 'Atenciones cerradas, más reciente primero' })
  encounters: PortalHistoryEncounterDto[]
}
