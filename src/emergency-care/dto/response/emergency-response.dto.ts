import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { ARRIVAL_MODES, EMERGENCY_DISPOSITIONS, EMERGENCY_VISIT_STATUSES } from '../../constants/emergency.constants'
import type { ArrivalMode, EmergencyDisposition, EmergencyVisitStatus } from '../../constants/emergency.constants'

export class TriageResponseDto {
  @ApiProperty() id: string
  @ApiProperty() visitId: string
  @ApiProperty({ minimum: 1, maximum: 5 }) level: number
  @ApiProperty({ example: 'II' }) levelLabel: string
  @ApiProperty({ description: 'Tiempo objetivo de atención en minutos' }) targetMinutes: number
  @ApiPropertyOptional({ nullable: true }) systolic: number | null
  @ApiPropertyOptional({ nullable: true }) diastolic: number | null
  @ApiPropertyOptional({ nullable: true }) heartRate: number | null
  @ApiPropertyOptional({ nullable: true }) respiratoryRate: number | null
  @ApiPropertyOptional({ nullable: true }) temperature: number | null
  @ApiPropertyOptional({ nullable: true }) oxygenSaturation: number | null
  @ApiPropertyOptional({ nullable: true }) glasgow: number | null
  @ApiPropertyOptional({ nullable: true }) painScore: number | null
  @ApiPropertyOptional({ nullable: true }) notes: string | null
  @ApiProperty() classifiedBy: string
  @ApiProperty() classifiedAt: Date
}

export class EmergencyVisitResponseDto {
  @ApiProperty() id: string
  @ApiProperty() facilityId: string
  @ApiProperty() patientId: string
  @ApiPropertyOptional({ nullable: true }) encounterId: string | null
  @ApiProperty({ enum: EMERGENCY_VISIT_STATUSES }) status: EmergencyVisitStatus
  @ApiProperty() arrivalAt: Date
  @ApiProperty({ enum: ARRIVAL_MODES }) arrivalMode: ArrivalMode
  @ApiProperty() chiefComplaint: string
  @ApiPropertyOptional({ nullable: true }) companionName: string | null
  @ApiPropertyOptional({ nullable: true }) companionRelationship: string | null
  @ApiPropertyOptional({ nullable: true }) companionPhone: string | null
  @ApiPropertyOptional({ nullable: true }) triageLevel: number | null
  @ApiPropertyOptional({ nullable: true }) triageLevelLabel: string | null
  @ApiPropertyOptional({ nullable: true }) firstTriagedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) lastTriagedAt: Date | null
  @ApiPropertyOptional({ nullable: true, description: 'Límite para iniciar la atención según el nivel vigente' }) targetAttentionAt: Date | null
  @ApiPropertyOptional({ nullable: true }) attentionStartedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) attendingUserId: string | null
  @ApiPropertyOptional({ nullable: true }) observationStartedAt: Date | null
  @ApiPropertyOptional({ enum: EMERGENCY_DISPOSITIONS, nullable: true }) disposition: EmergencyDisposition | null
  @ApiPropertyOptional({ nullable: true }) dispositionAt: Date | null
  @ApiPropertyOptional({ nullable: true }) dispositionNotes: string | null
  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Admisión de hospitalización (si la disposición es hospitalizacion)' })
  admissionId: string | null
  @ApiPropertyOptional({ nullable: true }) cancelReason: string | null
  @ApiProperty() createdAt: Date
  @ApiPropertyOptional({ type: [TriageResponseDto], description: 'Historial de triage (solo en el detalle)' }) triages?: TriageResponseDto[]
}

export class EmergencyBoardItemResponseDto extends EmergencyVisitResponseDto {
  @ApiProperty({ description: 'Minutos transcurridos desde la llegada' }) minutesSinceArrival: number
  @ApiPropertyOptional({ nullable: true, description: 'Minutos de espera desde la última clasificación (solo en espera de atención)' })
  minutesWaitingAttention: number | null
  @ApiProperty({ description: 'Supera el tiempo objetivo de su nivel de triage' }) exceedsTarget: boolean
}

export class TriageLevelCountResponseDto {
  @ApiProperty() level: number
  @ApiProperty() levelLabel: string
  @ApiProperty() visits: number
  @ApiProperty({ description: 'Atenciones iniciadas con nivel conocido' }) attended: number
  @ApiProperty() withinTarget: number
  @ApiPropertyOptional({ nullable: true }) withinTargetPercent: number | null
}

export class EmergencyMetricsResponseDto {
  @ApiProperty() from: Date
  @ApiProperty() to: Date
  @ApiProperty() totalVisits: number
  @ApiProperty({ type: [TriageLevelCountResponseDto] }) byLevel: TriageLevelCountResponseDto[]
  @ApiProperty({ description: 'Visitas sin clasificar' }) untriaged: number
  @ApiPropertyOptional({ nullable: true }) avgArrivalToTriageMinutes: number | null
  @ApiPropertyOptional({ nullable: true }) avgTriageToAttentionMinutes: number | null
  @ApiPropertyOptional({ nullable: true, description: '% de atenciones iniciadas dentro del tiempo objetivo' }) withinTargetPercent: number | null
}
