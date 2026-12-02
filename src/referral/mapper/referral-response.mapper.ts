import { REFERRAL_TRANSITIONS } from '../constants/referral.constants'
import { CounterReferenceResponseDto, ReferralResponseDto } from '../dto/response/referral-response.dto'
import { ReferralCounterReference } from '../model/referral-counter-reference.entity'
import { Referral } from '../model/referral.entity'

export interface ReferralMapOptions {
  /** Incluye datos internos. Falso para el portal. */
  internal?: boolean
}

export function mapCounterReferenceToDto(counter: ReferralCounterReference): CounterReferenceResponseDto {
  return {
    id: counter.id,
    findings: counter.findings,
    conduct: counter.conduct,
    recommendations: counter.recommendations,
    respondedAt: counter.respondedAt,
    professionalName: counter.professionalName,
    professionalRegistration: counter.professionalRegistration
  }
}

export function mapReferralToDto(referral: Referral, options: ReferralMapOptions = {}): ReferralResponseDto {
  const dto: ReferralResponseDto = {
    id: referral.id,
    number: referral.number,
    patientId: referral.patientId,
    facilityId: referral.facilityId,
    encounterId: referral.encounterId,
    type: referral.type,
    priority: referral.priority,
    status: referral.status,
    reason: referral.reason,
    clinicalSummary: referral.clinicalSummary,
    diagnosisCode: referral.diagnosisCode,
    diagnosisDescription: referral.diagnosisDescription,
    requestedService: referral.requestedService,
    targetSpecialtyId: referral.targetSpecialtyId,
    targetFacilityId: referral.targetFacilityId,
    externalInstitutionName: referral.externalInstitutionName,
    externalRepsCode: referral.externalRepsCode,
    externalCity: referral.externalCity,
    sentAt: referral.sentAt,
    acceptedAt: referral.acceptedAt,
    rejectedAt: referral.rejectedAt,
    rejectionReason: referral.rejectionReason,
    attendedAt: referral.attendedAt,
    closedAt: referral.closedAt,
    cancelledAt: referral.cancelledAt,
    createdAt: referral.createdAt,
    updatedAt: referral.updatedAt,
    counterReference:
      referral.counterReference === undefined ? undefined : referral.counterReference ? mapCounterReferenceToDto(referral.counterReference) : null
  }
  if (options.internal) {
    dto.referredBy = referral.referredBy
    dto.decidedBy = referral.decidedBy
    dto.decisionNotes = referral.decisionNotes
    dto.cancellationReason = referral.cancellationReason
    dto.allowedTransitions = REFERRAL_TRANSITIONS[referral.status]
  }
  return dto
}
