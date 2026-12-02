import { AuditTrailAction } from '../constants/audit-trail.constants'

/** Filtros normalizados para la consulta de auditoría. */
export interface AuditLogFilter {
  tenantId: string | null
  /** true solo para plataforma: no restringe por tenant. */
  allTenants?: boolean
  from: Date
  to: Date
  actorUserId?: string
  actions?: AuditTrailAction[]
  resourceTypes?: string[]
  resourceId?: string
  facilityId?: string
  requestId?: string
  ip?: string
  q?: string
  /** Accesos a un paciente: resource_id o after_summary->>'patientId'. */
  patientId?: string
}

export interface AuditCursor {
  ts: string
  id: string
}

/** Fila cruda devuelta por SQL. */
export interface AuditLogRow {
  id: string
  actor_user_id: string | null
  actor_email: string | null
  tenant_id: string | null
  facility_id: string | null
  action: AuditTrailAction
  resource_type: string
  resource_id: string | null
  timestamp: Date
  ts_cursor: string
  ip: string | null
  request_id: string | null
  before_summary: Record<string, unknown> | null
  after_summary: Record<string, unknown> | null
}
