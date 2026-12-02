import { AllergyResponseDto, PortalAllergyResponseDto } from '../dto/response/allergy-response.dto'
import { PatientAllergy } from '../model/patient-allergy.entity'

export function mapAllergyToDto(allergy: PatientAllergy): AllergyResponseDto {
  return {
    id: allergy.id,
    patientId: allergy.patientId,
    encounterId: allergy.encounterId,
    medicationId: allergy.medicationId,
    noKnownAllergies: allergy.noKnownAllergies,
    type: allergy.type,
    category: allergy.category,
    substance: allergy.substance,
    criticality: allergy.criticality,
    reactionSeverity: allergy.reactionSeverity,
    manifestations: allergy.manifestations ?? [],
    clinicalStatus: allergy.clinicalStatus,
    verificationStatus: allergy.verificationStatus,
    onsetDate: allergy.onsetDate,
    notes: allergy.notes,
    recordedBy: allergy.recordedBy,
    recordedAt: allergy.recordedAt,
    errorReason: allergy.errorReason,
    enteredInErrorAt: allergy.enteredInErrorAt,
    updatedAt: allergy.updatedAt
  }
}

export function mapAllergyToPortalDto(allergy: PatientAllergy): PortalAllergyResponseDto {
  return {
    id: allergy.id,
    noKnownAllergies: allergy.noKnownAllergies,
    type: allergy.type,
    category: allergy.category,
    substance: allergy.substance,
    criticality: allergy.criticality,
    reactionSeverity: allergy.reactionSeverity,
    manifestations: allergy.manifestations ?? [],
    clinicalStatus: allergy.clinicalStatus,
    verificationStatus: allergy.verificationStatus,
    onsetDate: allergy.onsetDate,
    recordedAt: allergy.recordedAt
  }
}
