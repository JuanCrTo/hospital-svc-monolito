import { AuditLogResponseDto } from '../dto/response/audit-log-response.dto'
import { AuditLogRow } from '../interfaces/audit-trail.interface'
import { redactSummary } from '../utils/redaction.util'

/** Fila SQL → DTO, con redacción de summaries. */
export const toAuditLogResponse = (row: AuditLogRow): AuditLogResponseDto => ({
  id: row.id,
  actorUserId: row.actor_user_id,
  actorEmail: row.actor_email,
  tenantId: row.tenant_id,
  facilityId: row.facility_id,
  action: row.action,
  resourceType: row.resource_type,
  resourceId: row.resource_id,
  timestamp: new Date(row.timestamp),
  ip: row.ip,
  requestId: row.request_id,
  beforeSummary: redactSummary(row.before_summary),
  afterSummary: redactSummary(row.after_summary)
})
