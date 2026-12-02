import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import {
  AUDIT_DEFAULT_LIMIT,
  AUDIT_DEFAULT_WINDOW_HOURS,
  AUDIT_EXPORT_MAX_ROWS,
  AUDIT_IMMUTABLE_TRIGGER,
  AUDIT_MAX_LIMIT,
  AUDIT_MAX_RANGE_DAYS,
  AUDIT_OFF_HOURS_END,
  AUDIT_OFF_HOURS_START,
  AUDIT_TIMEZONE,
  AUDIT_TOP_ACTORS
} from '../constants/audit-trail.constants'
import { AuditLogQueryRequestDto, AuditPageRequestDto, AuditRangeRequestDto } from '../dto/request/audit-log-query-request.dto'
import { AuditLogPageResponseDto, AuditLogResponseDto } from '../dto/response/audit-log-response.dto'
import { PlatformSecurityEventQueryRequestDto } from '../dto/request/security-event-query-request.dto'
import { ChainIntegrityResponseDto, SecurityEventResponseDto } from '../dto/response/security-event-response.dto'
import { AuditIntegrityResponseDto, AuditStatsResponseDto } from '../dto/response/audit-stats-response.dto'
import { AuditLogFilter, AuditLogRow } from '../interfaces/audit-trail.interface'
import { toAuditLogResponse } from '../mapper/audit-log-response.mapper'
import { csvLine } from '../utils/csv.util'
import { decodeCursor, encodeCursor } from '../utils/cursor.util'
import { escapeLike } from '../utils/sql.util'

const DAY_MS = 24 * 60 * 60 * 1000

const SELECT_COLUMNS = `
  a."id", a."actor_user_id", u."email" AS "actor_email", a."tenant_id", a."facility_id", a."action",
  a."resource_type", a."resource_id", a."timestamp",
  to_char(a."timestamp" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "ts_cursor",
  a."ip", a."request_id", a."before_summary", a."after_summary"
`
const FROM_CLAUSE = `FROM "audit_logs" a LEFT JOIN "users" u ON u."id" = a."actor_user_id"`

const CSV_HEADER = [
  'id',
  'timestamp',
  'tenant_id',
  'facility_id',
  'actor_user_id',
  'actor_email',
  'action',
  'resource_type',
  'resource_id',
  'ip',
  'request_id',
  'before_summary',
  'after_summary'
]

/** Constructor simple de WHERE parametrizado. */
class WhereBuilder {
  readonly clauses: string[] = []
  readonly params: unknown[] = []

  add(sql: (next: () => string) => string, ...values: unknown[]): void {
    let index = 0
    this.clauses.push(
      sql(() => {
        this.params.push(values[index++])
        return `$${this.params.length}`
      })
    )
  }

  toSql(): string {
    return this.clauses.length ? `WHERE ${this.clauses.join(' AND ')}` : ''
  }
}

/** Consulta, trazas, estadísticas, exportación e integridad de la bitácora de auditoría. */
@Injectable()
export class AuditTrailService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  // ── Normalización de filtros ──────────────────────────────────────────────

  /** Tenant obligatorio para rutas de tenant. */
  requireTenant(tenantId: string | null): string {
    if (!tenantId) throw new ForbiddenException('Se requiere contexto de tenant para consultar la auditoría')
    return tenantId
  }

  resolveRange(dto: AuditRangeRequestDto): { from: Date; to: Date } {
    const to = dto.to ? new Date(dto.to) : new Date()
    const from = dto.from ? new Date(dto.from) : new Date(to.getTime() - AUDIT_DEFAULT_WINDOW_HOURS * 60 * 60 * 1000)
    if (from.getTime() >= to.getTime()) throw new BadRequestException('"from" debe ser anterior a "to"')
    if (to.getTime() - from.getTime() > AUDIT_MAX_RANGE_DAYS * DAY_MS) {
      throw new BadRequestException(`El rango máximo es de ${AUDIT_MAX_RANGE_DAYS} días`)
    }
    return { from, to }
  }

  buildFilter(dto: AuditLogQueryRequestDto, tenantId: string | null, allTenants = false): AuditLogFilter {
    return {
      ...this.resolveRange(dto),
      tenantId,
      allTenants,
      actorUserId: dto.actorUserId,
      actions: dto.actions,
      resourceTypes: dto.resourceTypes,
      resourceId: dto.resourceId,
      facilityId: dto.facilityId,
      requestId: dto.requestId,
      ip: dto.ip,
      q: dto.q
    }
  }

  pageFilter(dto: AuditPageRequestDto, tenantId: string, extra: Partial<AuditLogFilter>): AuditLogFilter {
    return { ...this.resolveRange(dto), tenantId, actions: dto.actions, ...extra }
  }

  private buildWhere(filter: AuditLogFilter): WhereBuilder {
    const where = new WhereBuilder()
    if (!filter.allTenants || filter.tenantId) {
      // Siempre se filtra por tenant salvo plataforma sin tenantId
      if (!filter.tenantId) throw new ForbiddenException('Se requiere contexto de tenant')
      where.add(p => `a."tenant_id" = ${p()}`, filter.tenantId)
    }
    where.add(p => `a."timestamp" >= ${p()}`, filter.from)
    where.add(p => `a."timestamp" < ${p()}`, filter.to)
    if (filter.actorUserId) where.add(p => `a."actor_user_id" = ${p()}`, filter.actorUserId)
    if (filter.actions?.length) where.add(p => `a."action" = ANY(${p()}::varchar[])`, filter.actions)
    if (filter.resourceTypes?.length) where.add(p => `a."resource_type" = ANY(${p()}::varchar[])`, filter.resourceTypes)
    if (filter.resourceId) where.add(p => `a."resource_id" = ${p()}`, filter.resourceId)
    if (filter.facilityId) where.add(p => `a."facility_id" = ${p()}`, filter.facilityId)
    if (filter.requestId) where.add(p => `a."request_id" = ${p()}`, filter.requestId)
    if (filter.ip) where.add(p => `a."ip" = ${p()}`, filter.ip)
    if (filter.patientId) {
      where.add(p => `(a."resource_id" = ${p()}::uuid OR a."after_summary"->>'patientId' = ${p()}::text)`, filter.patientId, filter.patientId)
    }
    if (filter.q) {
      where.add(
        p => {
          const pattern = p()
          return `(COALESCE(a."before_summary"::text, '') ILIKE ${pattern} ESCAPE '\\' OR COALESCE(a."after_summary"::text, '') ILIKE ${pattern} ESCAPE '\\')`
        },
        `%${escapeLike(filter.q)}%`
      )
    }
    return where
  }

  // ── Consulta ──────────────────────────────────────────────────────────────

  async list(filter: AuditLogFilter, cursor?: string, limit = AUDIT_DEFAULT_LIMIT): Promise<AuditLogPageResponseDto> {
    const pageSize = Math.min(Math.max(limit, 1), AUDIT_MAX_LIMIT)
    const where = this.buildWhere(filter)
    if (cursor) {
      const decoded = decodeCursor(cursor)
      where.add(p => `(a."timestamp", a."id") < (${p()}::timestamptz, ${p()}::uuid)`, decoded.ts, decoded.id)
    }
    where.params.push(pageSize + 1)
    const rows: AuditLogRow[] = await this.dataSource.query(
      `SELECT ${SELECT_COLUMNS} ${FROM_CLAUSE} ${where.toSql()} ORDER BY a."timestamp" DESC, a."id" DESC LIMIT $${where.params.length}`,
      where.params
    )
    const hasMore = rows.length > pageSize
    const page = hasMore ? rows.slice(0, pageSize) : rows
    const last = page[page.length - 1]
    return {
      items: page.map(toAuditLogResponse),
      nextCursor: hasMore && last ? encodeCursor({ ts: last.ts_cursor, id: last.id }) : null,
      from: filter.from,
      to: filter.to
    }
  }

  async findById(id: string, tenantId: string): Promise<AuditLogResponseDto> {
    const rows: AuditLogRow[] = await this.dataSource.query(
      `SELECT ${SELECT_COLUMNS} ${FROM_CLAUSE} WHERE a."id" = $1 AND a."tenant_id" = $2 LIMIT 1`,
      [id, tenantId]
    )
    if (!rows[0]) throw new NotFoundException('Registro de auditoría no encontrado')
    return toAuditLogResponse(rows[0])
  }

  // ── Estadísticas ──────────────────────────────────────────────────────────

  async stats(dto: AuditRangeRequestDto, tenantId: string): Promise<AuditStatsResponseDto> {
    const { from, to } = this.resolveRange(dto)
    const base = `FROM "audit_logs" a WHERE a."tenant_id" = $1 AND a."timestamp" >= $2 AND a."timestamp" < $3`
    const params = [tenantId, from, to]

    const [summary, byAction, byResourceType, topActors, byDay] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*)::int AS "total",
           COUNT(*) FILTER (WHERE EXTRACT(HOUR FROM a."timestamp" AT TIME ZONE '${AUDIT_TIMEZONE}') >= ${AUDIT_OFF_HOURS_START}
             OR EXTRACT(HOUR FROM a."timestamp" AT TIME ZONE '${AUDIT_TIMEZONE}') < ${AUDIT_OFF_HOURS_END})::int AS "off_hours",
           COUNT(*) FILTER (WHERE a."action" = 'EXPORT')::int AS "exports",
           COUNT(*) FILTER (WHERE a."action" = 'PRINT')::int AS "prints"
         ${base}`,
        params
      ) as Promise<Array<{ total: number; off_hours: number; exports: number; prints: number }>>,
      this.dataSource.query(
        `SELECT a."action" AS "key", COUNT(*)::int AS "count" ${base} GROUP BY a."action" ORDER BY "count" DESC`,
        params
      ) as Promise<Array<{ key: string; count: number }>>,
      this.dataSource.query(
        `SELECT a."resource_type" AS "key", COUNT(*)::int AS "count" ${base} GROUP BY a."resource_type" ORDER BY "count" DESC`,
        params
      ) as Promise<Array<{ key: string; count: number }>>,
      this.dataSource.query(
        `SELECT t."actor_user_id", u."email" AS "actor_email", t."count"
         FROM (SELECT a."actor_user_id", COUNT(*)::int AS "count" ${base} GROUP BY a."actor_user_id" ORDER BY "count" DESC LIMIT ${AUDIT_TOP_ACTORS}) t
         LEFT JOIN "users" u ON u."id" = t."actor_user_id"
         ORDER BY t."count" DESC`,
        params
      ) as Promise<Array<{ actor_user_id: string | null; actor_email: string | null; count: number }>>,
      this.dataSource.query(
        `SELECT to_char(date_trunc('day', a."timestamp" AT TIME ZONE '${AUDIT_TIMEZONE}'), 'YYYY-MM-DD') AS "day", COUNT(*)::int AS "count"
         ${base} GROUP BY 1 ORDER BY 1`,
        params
      ) as Promise<Array<{ day: string; count: number }>>
    ])

    const totals = summary[0] ?? { total: 0, off_hours: 0, exports: 0, prints: 0 }
    return {
      from,
      to,
      total: totals.total,
      byAction,
      byResourceType,
      topActors: topActors.map(row => ({ actorUserId: row.actor_user_id, actorEmail: row.actor_email, count: row.count })),
      byDay,
      offHoursCount: totals.off_hours,
      exportCount: totals.exports,
      printCount: totals.prints
    }
  }

  // ── Exportación CSV ───────────────────────────────────────────────────────

  async exportCsv(filter: AuditLogFilter, actorUserId: string): Promise<{ csv: string; rows: number; truncated: boolean }> {
    const where = this.buildWhere(filter)
    where.params.push(AUDIT_EXPORT_MAX_ROWS + 1)
    const rows: AuditLogRow[] = await this.dataSource.query(
      `SELECT ${SELECT_COLUMNS} ${FROM_CLAUSE} ${where.toSql()} ORDER BY a."timestamp" DESC, a."id" DESC LIMIT $${where.params.length}`,
      where.params
    )
    const truncated = rows.length > AUDIT_EXPORT_MAX_ROWS
    const data = truncated ? rows.slice(0, AUDIT_EXPORT_MAX_ROWS) : rows

    const chunks: string[] = ['﻿', csvLine(CSV_HEADER)]
    for (const row of data) {
      const item = toAuditLogResponse(row)
      chunks.push(
        csvLine([
          item.id,
          item.timestamp.toISOString(),
          item.tenantId,
          item.facilityId,
          item.actorUserId,
          item.actorEmail,
          item.action,
          item.resourceType,
          item.resourceId,
          item.ip,
          item.requestId,
          item.beforeSummary,
          item.afterSummary
        ])
      )
    }

    // La propia exportación queda auditada
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'audit_log',
      actorUserId,
      tenantId: filter.tenantId,
      afterSummary: {
        filtros: {
          from: filter.from.toISOString(),
          to: filter.to.toISOString(),
          actorUserId: filter.actorUserId ?? null,
          actions: filter.actions ?? null,
          resourceTypes: filter.resourceTypes ?? null,
          resourceId: filter.resourceId ?? null,
          facilityId: filter.facilityId ?? null,
          requestId: filter.requestId ?? null,
          ip: filter.ip ?? null,
          q: filter.q ?? null
        },
        filas: data.length,
        truncado: truncated
      }
    })

    return { csv: chunks.join(''), rows: data.length, truncated }
  }

  // ── Integridad ────────────────────────────────────────────────────────────

  async integrity(tenantId: string): Promise<AuditIntegrityResponseDto> {
    const [triggerRows, rlsRows, countRows] = await Promise.all([
      this.dataSource.query(
        `SELECT t."tgenabled" AS "enabled"
         FROM pg_trigger t JOIN pg_class c ON c."oid" = t."tgrelid"
         WHERE c."relname" = 'audit_logs' AND t."tgname" = $1 AND NOT t."tgisinternal"`,
        [AUDIT_IMMUTABLE_TRIGGER]
      ) as Promise<Array<{ enabled: string }>>,
      this.dataSource.query(
        `SELECT c."relrowsecurity" AS "rls" FROM pg_class c WHERE c."relname" = 'audit_logs' AND c."relkind" = 'r' LIMIT 1`
      ) as Promise<Array<{ rls: boolean }>>,
      this.dataSource.query(
        `SELECT COUNT(*)::int AS "total", MIN(a."timestamp") AS "first", MAX(a."timestamp") AS "last" FROM "audit_logs" a WHERE a."tenant_id" = $1`,
        [tenantId]
      ) as Promise<Array<{ total: number; first: Date | null; last: Date | null }>>
    ])
    const trigger = triggerRows[0]
    const counts = countRows[0]
    const chain = await this.verifyChain('audit_logs', tenantId)
    return {
      chain,
      triggerName: AUDIT_IMMUTABLE_TRIGGER,
      triggerExists: !!trigger,
      // tgenabled: O/A/R habilitado, D deshabilitado
      triggerEnabled: !!trigger && trigger.enabled !== 'D',
      rowLevelSecurity: rlsRows[0]?.rls === true,
      totalRecords: counts?.total ?? 0,
      firstEventAt: counts?.first ?? null,
      lastEventAt: counts?.last ?? null,
      checkedAt: new Date()
    }
  }

  /** Recorre la cadena de hashes (función audit_chain_verify en BD; RLS limita a la cadena del propio hospital). */
  async verifyChain(table: 'audit_logs' | 'security_events', chainKey: string): Promise<ChainIntegrityResponseDto> {
    const [row]: Array<{ checked: string; first_broken_seq: string | null; last_hash: string | null }> = await this.dataSource.query(
      'SELECT "checked", "first_broken_seq", "last_hash" FROM audit_chain_verify($1, $2)',
      [table, chainKey]
    )
    const broken = row?.first_broken_seq ?? null
    return {
      table,
      chainKey,
      checked: Number(row?.checked ?? 0),
      valid: broken === null,
      firstBrokenSeq: broken === null ? null : Number(broken),
      lastHash: row?.last_hash ?? null,
      checkedAt: new Date()
    }
  }

  /** Eventos de autenticación. `tenantId` obligatorio para hospitales; la plataforma puede omitirlo. */
  async listSecurityEvents(query: PlatformSecurityEventQueryRequestDto, tenantId: string | null): Promise<SecurityEventResponseDto[]> {
    const where: string[] = []
    const params: unknown[] = []
    const add = (column: string, operator: string, value: unknown) => {
      params.push(value)
      where.push(`"${column}" ${operator} $${params.length}`)
    }
    if (tenantId) add('tenant_id', '=', tenantId)
    if (query.eventType) add('event_type', '=', query.eventType)
    if (query.outcome) add('outcome', '=', query.outcome)
    if (query.userId) add('user_id', '=', query.userId)
    if (query.email) add('email', '=', query.email.trim().toLowerCase())
    if (query.from) add('occurred_at', '>=', query.from)
    if (query.to) add('occurred_at', '<', query.to)
    params.push(Math.min(query.limit ?? 100, 500))
    const rows: Array<Record<string, any>> = await this.dataSource.query(
      `SELECT "id", "event_type", "outcome", "user_id", "email", "tenant_id", "ip", "user_agent", "details", "occurred_at"
       FROM "security_events" ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY "occurred_at" DESC, "chain_seq" DESC LIMIT $${params.length}`,
      params
    )
    return rows.map(row => ({
      id: row.id,
      eventType: row.event_type,
      outcome: row.outcome,
      userId: row.user_id,
      email: row.email,
      tenantId: row.tenant_id,
      ip: row.ip,
      userAgent: row.user_agent,
      details: row.details,
      occurredAt: row.occurred_at
    }))
  }
}
