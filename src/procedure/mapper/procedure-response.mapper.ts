import { Procedure } from '../model/procedure.entity'
import { ProcedureAddendum } from '../model/procedure-addendum.entity'
import { PortalProcedureResponseDto, ProcedureAddendumResponseDto, ProcedureResponseDto } from '../dto/response/procedure-response.dto'

export function mapProcedureAddendumToDto(addendum: ProcedureAddendum): ProcedureAddendumResponseDto {
  return { id: addendum.id, authorId: addendum.authorId, content: addendum.content, createdAt: addendum.createdAt }
}

function sortedAddenda(procedure: Procedure): ProcedureAddendumResponseDto[] {
  return [...(procedure.addenda ?? [])].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(mapProcedureAddendumToDto)
}

export function mapProcedureToDto(procedure: Procedure): ProcedureResponseDto {
  return {
    id: procedure.id,
    facilityId: procedure.facilityId,
    encounterId: procedure.encounterId,
    patientId: procedure.patientId,
    requestedBy: procedure.requestedBy,
    cupsCode: procedure.cupsCode,
    name: procedure.name,
    procedureType: procedure.procedureType,
    laterality: procedure.laterality,
    anatomicSite: procedure.anatomicSite,
    priority: procedure.priority,
    indication: procedure.indication,
    diagnosisCode: procedure.diagnosisCode,
    diagnosisDescription: procedure.diagnosisDescription,
    status: procedure.status,
    requestedAt: procedure.requestedAt,
    scheduledAt: procedure.scheduledAt,
    location: procedure.location,
    responsibleProfessionalId: procedure.responsibleProfessionalId,
    consent: {
      required: procedure.requiresConsent,
      signed: procedure.consentSigned,
      signedBy: procedure.consentSignedBy,
      signerRelationship: procedure.consentSignerRelationship,
      signedAt: procedure.consentSignedAt,
      documentId: procedure.consentDocumentId
    },
    report: {
      startedAt: procedure.startedAt,
      endedAt: procedure.endedAt,
      performedBy: procedure.performedBy,
      assistants: procedure.assistants,
      anesthesiaType: procedure.anesthesiaType,
      technique: procedure.technique,
      findings: procedure.findings,
      complications: procedure.complications,
      pathologySamplesSent: procedure.pathologySamplesSent
    },
    suspensionReason: procedure.suspensionReason,
    cancelledAt: procedure.cancelledAt,
    cancelReason: procedure.cancelReason,
    addenda: procedure.addenda ? sortedAddenda(procedure) : undefined,
    createdAt: procedure.createdAt,
    updatedAt: procedure.updatedAt
  }
}

export function mapProcedureToPortalDto(procedure: Procedure): PortalProcedureResponseDto {
  const done = procedure.status === 'realizado'
  return {
    id: procedure.id,
    cupsCode: procedure.cupsCode,
    name: procedure.name,
    procedureType: procedure.procedureType,
    laterality: procedure.laterality,
    anatomicSite: procedure.anatomicSite,
    status: procedure.status,
    requestedAt: procedure.requestedAt,
    scheduledAt: procedure.scheduledAt,
    location: procedure.location,
    consentRequired: procedure.requiresConsent,
    consentSigned: procedure.consentSigned,
    performedAt: done ? procedure.endedAt : null,
    findings: done ? procedure.findings : null,
    addenda: done ? sortedAddenda(procedure) : []
  }
}
