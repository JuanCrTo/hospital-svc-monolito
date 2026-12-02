import { ApiProperty } from '@nestjs/swagger'
import {
  ALLERGY_CATEGORIES,
  ALLERGY_CLINICAL_STATUSES,
  ALLERGY_CONFLICT_MATCH_TYPES,
  ALLERGY_CRITICALITIES,
  ALLERGY_REACTION_SEVERITIES,
  ALLERGY_TYPES,
  ALLERGY_VERIFICATION_STATUSES
} from '../../constants/allergy.constants'

export class AllergyResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  encounterId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  medicationId: string | null

  @ApiProperty({ example: false })
  noKnownAllergies: boolean

  @ApiProperty({ enum: ALLERGY_TYPES })
  type: string

  @ApiProperty({ enum: ALLERGY_CATEGORIES })
  category: string

  @ApiProperty({ example: 'Penicilina' })
  substance: string

  @ApiProperty({ enum: ALLERGY_CRITICALITIES })
  criticality: string

  @ApiProperty({ enum: ALLERGY_REACTION_SEVERITIES, nullable: true })
  reactionSeverity: string | null

  @ApiProperty({ type: [String] })
  manifestations: string[]

  @ApiProperty({ enum: ALLERGY_CLINICAL_STATUSES })
  clinicalStatus: string

  @ApiProperty({ enum: ALLERGY_VERIFICATION_STATUSES })
  verificationStatus: string

  @ApiProperty({ nullable: true, example: '2019-05-20' })
  onsetDate: string | null

  @ApiProperty({ nullable: true })
  notes: string | null

  @ApiProperty({ format: 'uuid' })
  recordedBy: string

  @ApiProperty()
  recordedAt: Date

  @ApiProperty({ nullable: true })
  errorReason: string | null

  @ApiProperty({ nullable: true })
  enteredInErrorAt: Date | null

  @ApiProperty()
  updatedAt: Date
}

/** Vista reducida para el portal del paciente. */
export class PortalAllergyResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  noKnownAllergies: boolean

  @ApiProperty({ enum: ALLERGY_TYPES })
  type: string

  @ApiProperty({ enum: ALLERGY_CATEGORIES })
  category: string

  @ApiProperty()
  substance: string

  @ApiProperty({ enum: ALLERGY_CRITICALITIES })
  criticality: string

  @ApiProperty({ enum: ALLERGY_REACTION_SEVERITIES, nullable: true })
  reactionSeverity: string | null

  @ApiProperty({ type: [String] })
  manifestations: string[]

  @ApiProperty({ enum: ALLERGY_CLINICAL_STATUSES })
  clinicalStatus: string

  @ApiProperty({ enum: ALLERGY_VERIFICATION_STATUSES })
  verificationStatus: string

  @ApiProperty({ nullable: true })
  onsetDate: string | null

  @ApiProperty()
  recordedAt: Date
}

export class AllergyConflictResponseDto {
  @ApiProperty({ format: 'uuid' })
  medicationId: string

  @ApiProperty({ example: 'Amoxicilina 500 mg' })
  medicationName: string

  @ApiProperty({ example: 'Amoxicilina' })
  activeIngredient: string

  @ApiProperty({ format: 'uuid' })
  allergyId: string

  @ApiProperty({ example: 'Amoxicilina' })
  substance: string

  @ApiProperty({ enum: ALLERGY_CONFLICT_MATCH_TYPES, description: 'Cómo se detectó el conflicto' })
  matchType: string

  @ApiProperty({ nullable: true, example: 'Penicilinas', description: 'Familia de la alergia (solo en drug_class / related_class)' })
  allergyClass: string | null

  @ApiProperty({ nullable: true, example: 'Cefalosporinas', description: 'Familia del medicamento (solo en drug_class / related_class)' })
  medicationClass: string | null

  @ApiProperty({ enum: ALLERGY_TYPES })
  type: string

  @ApiProperty({ enum: ALLERGY_CRITICALITIES })
  criticality: string

  @ApiProperty({ enum: ALLERGY_REACTION_SEVERITIES, nullable: true })
  reactionSeverity: string | null

  @ApiProperty({ enum: ALLERGY_VERIFICATION_STATUSES })
  verificationStatus: string
}

export class AllergyCheckResponseDto {
  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ example: true })
  hasConflicts: boolean

  @ApiProperty({ example: false, description: 'El paciente tiene registro activo de "Sin alergias conocidas"' })
  noKnownAllergies: boolean

  @ApiProperty({ type: [AllergyConflictResponseDto] })
  conflicts: AllergyConflictResponseDto[]
}
