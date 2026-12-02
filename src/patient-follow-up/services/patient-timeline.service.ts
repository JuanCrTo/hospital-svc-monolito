import { BadRequestException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { TIMELINE_DEFAULT_LIMIT, TIMELINE_EVENT_TYPES, TIMELINE_SUMMARY_LENGTH, TimelineEventType } from '../constants/timeline.constants'
import { FollowUpActor, TimelineFilters, TimelineRow } from '../interfaces/follow-up.interface'
import { TimelineQueryRequestDto } from '../dto/request/timeline-query-request.dto'
import { PatientTimelineResponseDto, TimelineEventResponseDto } from '../dto/response/timeline-response.dto'

const L = TIMELINE_SUMMARY_LENGTH
/** Filtro de rango común: $3 = desde, $4 = hasta (ambos opcionales). */
const range = (column: string) => `($3::timestamptz IS NULL OR ${column} >= $3) AND ($4::timestamptz IS NULL OR ${column} <= $4)`

/**
 * Consultas de solo lectura por tipo de evento. Parámetros: $1 tenant, $2 paciente, $3 desde, $4 hasta, $5 límite.
 * Todas devuelven: id, occurred_at, title, summary, status, facility_id, encounter_id.
 */
const TIMELINE_QUERIES: Record<TimelineEventType, string> = {
  appointment: `
    SELECT a.id, a.starts_at AS occurred_at, 'Cita' AS title, LEFT(a.reason, ${L}) AS summary, a.status,
           a.facility_id, NULL::uuid AS encounter_id
    FROM appointments a
    WHERE a.tenant_id = $1 AND a.patient_id = $2 AND ${range('a.starts_at')}
    ORDER BY a.starts_at DESC LIMIT $5`,
  encounter: `
    SELECT e.id, e.opened_at AS occurred_at, 'Atención (encuentro)' AS title, LEFT(e.reason, ${L}) AS summary, e.status,
           e.facility_id, e.id AS encounter_id
    FROM encounters e
    WHERE e.tenant_id = $1 AND e.patient_id = $2 AND ${range('e.opened_at')}
    ORDER BY e.opened_at DESC LIMIT $5`,
  clinical_note: `
    SELECT n.id, n.created_at AS occurred_at, 'Nota clínica: ' || n.note_type AS title, LEFT(n.content, ${L}) AS summary,
           CASE WHEN n.amends_note_id IS NULL THEN NULL ELSE 'enmienda' END AS status, n.facility_id, n.encounter_id
    FROM clinical_notes n
    JOIN encounters e ON e.id = n.encounter_id AND e.tenant_id = n.tenant_id
    WHERE n.tenant_id = $1 AND e.patient_id = $2 AND ${range('n.created_at')}
    ORDER BY n.created_at DESC LIMIT $5`,
  diagnosis: `
    SELECT d.id, d.diagnosed_at AS occurred_at, 'Diagnóstico ' || d.code AS title, LEFT(d.description, ${L}) AS summary,
           d.diagnosis_type AS status, d.facility_id, d.encounter_id
    FROM diagnoses d
    JOIN encounters e ON e.id = d.encounter_id AND e.tenant_id = d.tenant_id
    WHERE d.tenant_id = $1 AND e.patient_id = $2 AND ${range('d.diagnosed_at')}
    ORDER BY d.diagnosed_at DESC LIMIT $5`,
  vital_sign: `
    SELECT v.id, v.measured_at AS occurred_at, 'Signos vitales' AS title,
           LEFT(CONCAT_WS(' · ',
             'PA ' || v.systolic || '/' || v.diastolic,
             'FC ' || v.heart_rate,
             'FR ' || v.respiratory_rate,
             'T ' || v.temperature || ' °C',
             'SpO2 ' || v.oxygen_saturation || '%',
             'Peso ' || v.weight
           ), ${L}) AS summary,
           NULL AS status, v.facility_id, v.encounter_id
    FROM vital_signs v
    JOIN encounters e ON e.id = v.encounter_id AND e.tenant_id = v.tenant_id
    WHERE v.tenant_id = $1 AND e.patient_id = $2 AND ${range('v.measured_at')}
    ORDER BY v.measured_at DESC LIMIT $5`,
  order: `
    SELECT o.id, o.requested_at AS occurred_at, 'Orden: ' || o.name AS title,
           LEFT(CONCAT_WS(' · ', o.order_type, o.code, 'prioridad ' || o.priority), ${L}) AS summary, o.status,
           o.facility_id, o.encounter_id
    FROM clinical_orders o
    WHERE o.tenant_id = $1 AND o.patient_id = $2 AND ${range('o.requested_at')}
    ORDER BY o.requested_at DESC LIMIT $5`,
  lab_result: `
    SELECT r.id, r.reported_at AS occurred_at, 'Resultado: ' || r.analyte_name AS title,
           LEFT(CONCAT_WS(' ', r.value, r.unit, '(' || r.interpretation || ')', 'ref. ' || r.reference_range), ${L}) AS summary,
           r.status, r.facility_id, o.encounter_id
    FROM lab_results r
    JOIN clinical_orders o ON o.id = r.order_id AND o.tenant_id = r.tenant_id
    WHERE r.tenant_id = $1 AND o.patient_id = $2 AND ${range('r.reported_at')}
    ORDER BY r.reported_at DESC LIMIT $5`,
  imaging_study: `
    SELECT s.id, s.performed_at AS occurred_at, 'Imagen: ' || s.study_type AS title,
           LEFT(COALESCE(s.impression, s.findings), ${L}) AS summary, s.status, s.facility_id, o.encounter_id
    FROM imaging_studies s
    JOIN clinical_orders o ON o.id = s.order_id AND o.tenant_id = s.tenant_id
    WHERE s.tenant_id = $1 AND o.patient_id = $2 AND ${range('s.performed_at')}
    ORDER BY s.performed_at DESC LIMIT $5`,
  prescription: `
    SELECT p.id, p.created_at AS occurred_at, 'Prescripción' AS title, LEFT(p.instructions, ${L}) AS summary,
           NULL AS status, p.facility_id, p.encounter_id
    FROM prescriptions p
    WHERE p.tenant_id = $1 AND p.patient_id = $2 AND ${range('p.created_at')}
    ORDER BY p.created_at DESC LIMIT $5`,
  admission: `
    SELECT a.id, a.admitted_at AS occurred_at, 'Hospitalización' AS title,
           CASE WHEN a.discharged_at IS NULL THEN 'En curso' ELSE 'Egreso: ' || to_char(a.discharged_at, 'YYYY-MM-DD HH24:MI') END AS summary,
           a.status, a.facility_id, a.encounter_id
    FROM admissions a
    WHERE a.tenant_id = $1 AND a.patient_id = $2 AND ${range('a.admitted_at')}
    ORDER BY a.admitted_at DESC LIMIT $5`,
  follow_up_plan: `
    SELECT f.id, f.created_at AS occurred_at, 'Plan de seguimiento: ' || f.title AS title,
           LEFT(CONCAT_WS(' · ', f.category, f.diagnosis_code, f.goal), ${L}) AS summary, f.status, f.facility_id, f.encounter_id
    FROM follow_up_plans f
    WHERE f.tenant_id = $1 AND f.patient_id = $2 AND ${range('f.created_at')}
    ORDER BY f.created_at DESC LIMIT $5`,
  follow_up_task: `
    SELECT t.id, COALESCE(t.completed_at, t.due_date::timestamptz) AS occurred_at, 'Tarea de seguimiento: ' || t.title AS title,
           LEFT(CONCAT_WS(' · ', t.task_type, t.result), ${L}) AS summary,
           CASE WHEN t.status = 'pendiente' AND t.due_date < CURRENT_DATE THEN 'vencida' ELSE t.status END AS status,
           f.facility_id, f.encounter_id
    FROM follow_up_tasks t
    JOIN follow_up_plans f ON f.id = t.plan_id AND f.tenant_id = t.tenant_id
    WHERE t.tenant_id = $1 AND t.patient_id = $2 AND ${range('COALESCE(t.completed_at, t.due_date::timestamptz)')}
    ORDER BY 2 DESC LIMIT $5`
}

/** Línea de tiempo del paciente: agrega eventos clínicos y administrativos existentes (solo lectura). */
@Injectable()
export class PatientTimelineService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly portalPatientService: PortalPatientService,
    private readonly auditService: AuditService
  ) {}

  async getTimeline(patientId: string, query: TimelineQueryRequestDto, actor: FollowUpActor): Promise<PatientTimelineResponseDto> {
    await this.portalPatientService.assertPatientExists(patientId, actor.tenantId)
    const filters = this.toFilters(query)

    // Cada tipo trae como máximo `limit + 1` filas; luego se mezclan y recortan
    const perType = await Promise.all(
      filters.types.map(async type => {
        const rows: TimelineRow[] = await this.dataSource.query(TIMELINE_QUERIES[type], [
          actor.tenantId,
          patientId,
          filters.from ?? null,
          filters.to ?? null,
          filters.limit + 1
        ])
        return rows.map(row => this.toEvent(type, row))
      })
    )
    const merged = perType.flat().sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    const truncated = merged.length > filters.limit
    const events = merged.slice(0, filters.limit)

    await this.auditService.record({
      action: 'READ',
      resourceType: 'patient_timeline',
      resourceId: patientId,
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      facilityId: actor.facilityId,
      afterSummary: { types: filters.types, from: filters.from ?? null, to: filters.to ?? null, events: events.length }
    })

    return { patientId, from: filters.from ?? null, to: filters.to ?? null, types: filters.types, truncated, events }
  }

  private toFilters(query: TimelineQueryRequestDto): TimelineFilters {
    const from = query.from ? new Date(query.from) : undefined
    const to = query.to ? this.endOfRange(query.to) : undefined
    if (from && to && from > to) throw new BadRequestException('from must be before to')
    return {
      from,
      to,
      types: query.types?.length ? query.types : [...TIMELINE_EVENT_TYPES],
      limit: query.limit ?? TIMELINE_DEFAULT_LIMIT
    }
  }

  /** Si `to` es solo fecha (YYYY-MM-DD), incluye el día completo. */
  private endOfRange(value: string): Date {
    const date = new Date(value)
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCHours(23, 59, 59, 999)
    return date
  }

  private toEvent(type: TimelineEventType, row: TimelineRow): TimelineEventResponseDto {
    return {
      type,
      occurredAt: new Date(row.occurred_at),
      title: row.title ?? type,
      summary: row.summary || null,
      status: row.status ?? null,
      resourceId: row.id,
      facilityId: row.facility_id ?? null,
      encounterId: row.encounter_id ?? null
    }
  }
}
