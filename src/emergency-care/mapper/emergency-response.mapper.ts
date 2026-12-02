import { TRIAGE_LEVEL_LABELS, TRIAGE_TARGET_MINUTES, TriageLevel } from '../constants/emergency.constants'
import { EmergencyBoardItemResponseDto, EmergencyVisitResponseDto, TriageResponseDto } from '../dto/response/emergency-response.dto'
import { EmergencyTriage } from '../model/emergency-triage.entity'
import { EmergencyVisit } from '../model/emergency-visit.entity'

const MINUTE_MS = 60_000

export function triageLabel(level: number | null): string | null {
  return level ? TRIAGE_LEVEL_LABELS[level as TriageLevel] : null
}

export function triageTargetMinutes(level: number): number {
  return TRIAGE_TARGET_MINUTES[level as TriageLevel]
}

/** Límite para iniciar la atención: última clasificación + tiempo objetivo del nivel vigente. */
export function targetAttentionAt(visit: EmergencyVisit): Date | null {
  if (!visit.triageLevel || !visit.lastTriagedAt) return null
  return new Date(visit.lastTriagedAt.getTime() + triageTargetMinutes(visit.triageLevel) * MINUTE_MS)
}

export function mapTriageToDto(triage: EmergencyTriage): TriageResponseDto {
  return {
    id: triage.id,
    visitId: triage.visitId,
    level: triage.level,
    levelLabel: triageLabel(triage.level) as string,
    targetMinutes: triageTargetMinutes(triage.level),
    systolic: triage.systolic,
    diastolic: triage.diastolic,
    heartRate: triage.heartRate,
    respiratoryRate: triage.respiratoryRate,
    temperature: triage.temperature,
    oxygenSaturation: triage.oxygenSaturation,
    glasgow: triage.glasgow,
    painScore: triage.painScore,
    notes: triage.notes,
    classifiedBy: triage.classifiedBy,
    classifiedAt: triage.classifiedAt
  }
}

export function mapVisitToDto(visit: EmergencyVisit, triages?: EmergencyTriage[]): EmergencyVisitResponseDto {
  const dto: EmergencyVisitResponseDto = {
    id: visit.id,
    facilityId: visit.facilityId,
    patientId: visit.patientId,
    encounterId: visit.encounterId,
    status: visit.status,
    arrivalAt: visit.arrivalAt,
    arrivalMode: visit.arrivalMode,
    chiefComplaint: visit.chiefComplaint,
    companionName: visit.companionName,
    companionRelationship: visit.companionRelationship,
    companionPhone: visit.companionPhone,
    triageLevel: visit.triageLevel,
    triageLevelLabel: triageLabel(visit.triageLevel),
    firstTriagedAt: visit.firstTriagedAt,
    lastTriagedAt: visit.lastTriagedAt,
    targetAttentionAt: targetAttentionAt(visit),
    attentionStartedAt: visit.attentionStartedAt,
    attendingUserId: visit.attendingUserId,
    observationStartedAt: visit.observationStartedAt,
    disposition: visit.disposition,
    dispositionAt: visit.dispositionAt,
    dispositionNotes: visit.dispositionNotes,
    admissionId: visit.admissionId ?? null,
    cancelReason: visit.cancelReason,
    createdAt: visit.createdAt
  }
  if (triages) dto.triages = triages.map(mapTriageToDto)
  return dto
}

export function mapBoardItemToDto(visit: EmergencyVisit, now: Date): EmergencyBoardItemResponseDto {
  const target = targetAttentionAt(visit)
  const waitingAttention = visit.status === 'en_espera_atencion' && visit.lastTriagedAt
  return {
    ...mapVisitToDto(visit),
    minutesSinceArrival: Math.max(0, Math.floor((now.getTime() - visit.arrivalAt.getTime()) / MINUTE_MS)),
    minutesWaitingAttention: waitingAttention ? Math.max(0, Math.floor((now.getTime() - visit.lastTriagedAt!.getTime()) / MINUTE_MS)) : null,
    // Solo cuenta mientras el paciente espera al médico (nivel I con objetivo 0 queda vencido de inmediato)
    exceedsTarget: Boolean(waitingAttention && target && now.getTime() > target.getTime())
  }
}
