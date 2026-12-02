/** Tipo de reacción adversa (FHIR AllergyIntolerance.type). */
export const ALLERGY_TYPES = ['allergy', 'intolerance'] as const
export type AllergyType = (typeof ALLERGY_TYPES)[number]

export const ALLERGY_CATEGORIES = ['medication', 'food', 'environment', 'biologic', 'other'] as const
export type AllergyCategory = (typeof ALLERGY_CATEGORIES)[number]

export const ALLERGY_CRITICALITIES = ['low', 'high', 'unable-to-assess'] as const
export type AllergyCriticality = (typeof ALLERGY_CRITICALITIES)[number]

export const ALLERGY_REACTION_SEVERITIES = ['mild', 'moderate', 'severe', 'anaphylaxis'] as const
export type AllergyReactionSeverity = (typeof ALLERGY_REACTION_SEVERITIES)[number]

export const ALLERGY_CLINICAL_STATUSES = ['active', 'inactive', 'resolved'] as const
export type AllergyClinicalStatus = (typeof ALLERGY_CLINICAL_STATUSES)[number]

export const ALLERGY_VERIFICATION_STATUSES = ['unconfirmed', 'confirmed', 'refuted', 'entered-in-error'] as const
export type AllergyVerificationStatus = (typeof ALLERGY_VERIFICATION_STATUSES)[number]

/** Estados de verificación que se consideran clínicamente vigentes (excluye refutada y error). */
export const ALLERGY_EFFECTIVE_VERIFICATIONS: AllergyVerificationStatus[] = ['unconfirmed', 'confirmed']

/** Texto estándar del registro "Sin alergias conocidas". */
export const NO_KNOWN_ALLERGIES_LABEL = 'Sin alergias conocidas'

export const ALLERGY_RESOURCE_TYPE = 'patient_allergy'

export const MAX_MANIFESTATIONS = 20

/** Longitud mínima para coincidencias parciales por nombre/principio activo. */
export const MIN_SUBSTANCE_MATCH_LENGTH = 4

/** drug_class: misma familia farmacológica; related_class: familia emparentada (reactividad cruzada parcial). */
export const ALLERGY_CONFLICT_MATCH_TYPES = ['medication', 'active_ingredient', 'name', 'drug_class', 'related_class'] as const
export type AllergyConflictMatchType = (typeof ALLERGY_CONFLICT_MATCH_TYPES)[number]
