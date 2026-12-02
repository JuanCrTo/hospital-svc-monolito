import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf
} from 'class-validator'
import {
  ALLERGY_CATEGORIES,
  ALLERGY_CLINICAL_STATUSES,
  ALLERGY_CRITICALITIES,
  ALLERGY_REACTION_SEVERITIES,
  ALLERGY_TYPES,
  ALLERGY_VERIFICATION_STATUSES,
  AllergyCategory,
  AllergyClinicalStatus,
  AllergyCriticality,
  AllergyReactionSeverity,
  AllergyType,
  AllergyVerificationStatus,
  MAX_MANIFESTATIONS
} from '../../constants/allergy.constants'

/** Acepta lista o texto separado por comas/punto y coma. */
const toManifestations = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'string')
    return value
      .split(/[,;\n]/)
      .map(item => item.trim())
      .filter(Boolean)
  return value
}

const EDITABLE_VERIFICATIONS = ALLERGY_VERIFICATION_STATUSES.filter(status => status !== 'entered-in-error')

export class CreateAllergyRequestDto {
  @ApiPropertyOptional({ example: false, default: false, description: 'Registrar "Sin alergias conocidas" (NKA). Ignora tipo/categoría/sustancia.' })
  @IsOptional()
  @IsBoolean()
  noKnownAllergies?: boolean

  @ApiPropertyOptional({ enum: ALLERGY_TYPES, example: 'allergy', description: 'Requerido salvo NKA' })
  @ValidateIf((dto: CreateAllergyRequestDto) => !dto.noKnownAllergies)
  @IsIn(ALLERGY_TYPES)
  type?: AllergyType

  @ApiPropertyOptional({ enum: ALLERGY_CATEGORIES, example: 'medication', description: 'Requerido salvo NKA' })
  @ValidateIf((dto: CreateAllergyRequestDto) => !dto.noKnownAllergies)
  @IsIn(ALLERGY_CATEGORIES)
  category?: AllergyCategory

  @ApiPropertyOptional({
    example: 'Penicilina',
    maxLength: 255,
    description: 'Agente/sustancia. Si se envía medicationId y se omite, se usa el principio activo.'
  })
  @ValidateIf((dto: CreateAllergyRequestDto) => !dto.noKnownAllergies && !dto.medicationId)
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  substance?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Medicamento del catálogo de farmacia (solo categoría medication)' })
  @IsOptional()
  @IsUUID()
  medicationId?: string

  @ApiPropertyOptional({ enum: ALLERGY_CRITICALITIES, default: 'unable-to-assess' })
  @IsOptional()
  @IsIn(ALLERGY_CRITICALITIES)
  criticality?: AllergyCriticality

  @ApiPropertyOptional({ enum: ALLERGY_REACTION_SEVERITIES, example: 'severe' })
  @IsOptional()
  @IsIn(ALLERGY_REACTION_SEVERITIES)
  reactionSeverity?: AllergyReactionSeverity

  @ApiPropertyOptional({ type: [String], example: ['Urticaria', 'Edema de glotis'], description: 'Lista o texto separado por comas' })
  @IsOptional()
  @Transform(toManifestations)
  @IsArray()
  @ArrayMaxSize(MAX_MANIFESTATIONS)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  manifestations?: string[]

  @ApiPropertyOptional({ enum: ALLERGY_CLINICAL_STATUSES, default: 'active' })
  @IsOptional()
  @IsIn(ALLERGY_CLINICAL_STATUSES)
  clinicalStatus?: AllergyClinicalStatus

  @ApiPropertyOptional({ enum: EDITABLE_VERIFICATIONS, default: 'unconfirmed' })
  @IsOptional()
  @IsIn(EDITABLE_VERIFICATIONS)
  verificationStatus?: AllergyVerificationStatus

  @ApiPropertyOptional({ example: '2019-05-20', description: 'Fecha de inicio (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString({ strict: true })
  onsetDate?: string

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Encuentro en el que se registró' })
  @IsOptional()
  @IsUUID()
  encounterId?: string
}

/** Cambios permitidos: estado, verificación, criticidad, reacción y notas. */
export class UpdateAllergyRequestDto {
  @ApiPropertyOptional({ enum: ALLERGY_CLINICAL_STATUSES })
  @IsOptional()
  @IsIn(ALLERGY_CLINICAL_STATUSES)
  clinicalStatus?: AllergyClinicalStatus

  @ApiPropertyOptional({ enum: EDITABLE_VERIFICATIONS, description: 'Para "error" use POST .../entered-in-error' })
  @IsOptional()
  @IsIn(EDITABLE_VERIFICATIONS)
  verificationStatus?: AllergyVerificationStatus

  @ApiPropertyOptional({ enum: ALLERGY_CRITICALITIES })
  @IsOptional()
  @IsIn(ALLERGY_CRITICALITIES)
  criticality?: AllergyCriticality

  @ApiPropertyOptional({ enum: ALLERGY_REACTION_SEVERITIES, nullable: true })
  @IsOptional()
  @IsIn(ALLERGY_REACTION_SEVERITIES)
  reactionSeverity?: AllergyReactionSeverity

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(toManifestations)
  @IsArray()
  @ArrayMaxSize(MAX_MANIFESTATIONS)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  manifestations?: string[]

  @ApiPropertyOptional({ example: '2019-05-20' })
  @IsOptional()
  @IsDateString({ strict: true })
  onsetDate?: string

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string
}

export class MarkAllergyErrorRequestDto {
  @ApiProperty({ example: 'Registrado en el paciente equivocado', maxLength: 500 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string
}
