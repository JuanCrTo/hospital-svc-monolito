import { BACKGROUND_TYPES } from '../constants/clinical-background.constants'
import { BackgroundResponseDto, BackgroundSummaryResponseDto } from '../dto/response/background-response.dto'
import { PatientBackground } from '../model/patient-background.entity'

export interface BackgroundMapOptions {
  /** Incluye datos internos (autor, anulación). Falso para el portal. */
  internal?: boolean
}

export function mapBackgroundToDto(entity: PatientBackground, options: BackgroundMapOptions = {}): BackgroundResponseDto {
  const dto: BackgroundResponseDto = {
    id: entity.id,
    patientId: entity.patientId,
    encounterId: entity.encounterId,
    type: entity.type,
    description: entity.description,
    cie10Code: entity.cie10Code,
    onsetDate: entity.onsetDate,
    onsetAge: entity.onsetAge,
    status: entity.status,
    relationship: entity.relationship,
    substance: entity.substance,
    frequency: entity.frequency,
    quantity: entity.quantity,
    obstetricData: entity.obstetricData,
    notes: entity.notes,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    version: entity.version
  }
  if (options.internal) {
    dto.recordedBy = entity.recordedBy
    dto.voidedAt = entity.voidedAt
    dto.voidedBy = entity.voidedBy
    dto.voidReason = entity.voidReason
  }
  return dto
}

/** Agrupa por tipo en el orden clínico estándar; omite tipos sin registros. */
export function mapBackgroundSummary(
  patientId: string,
  items: PatientBackground[],
  options: BackgroundMapOptions = {}
): BackgroundSummaryResponseDto {
  const groups = BACKGROUND_TYPES.map(type => {
    const ofType = items.filter(item => item.type === type)
    return {
      type,
      total: ofType.length,
      active: ofType.filter(item => item.status === 'activo').length,
      items: ofType.map(item => mapBackgroundToDto(item, options))
    }
  }).filter(group => group.total > 0)
  return { patientId, total: items.length, groups }
}
