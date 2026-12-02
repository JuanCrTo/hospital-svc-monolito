import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DEFAULT_SECURITY_HOURS, HOSPITAL_SCOPE_REQUIRED, RECENT_SECURITY_EVENTS_LIMIT } from '../constants/admin-dashboard.constants'
import { DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { int, maskEmail } from '../utils/number.util'

const unavailable = (): Json => ({ available: false, reason: HOSPITAL_SCOPE_REQUIRED })

/** Eventos de seguridad recientes (los de autenticación ya registrados) e integridad de la bitácora y su anclaje. */
@Injectable()
export class AdminSecurityService {
  constructor(private readonly dataSource: DataSource) {}

  async security(s: DashboardScope, hours = DEFAULT_SECURITY_HOURS): Promise<Json> {
    if (!s.hospitalWide) return unavailable()
    // security_events no tiene RLS por hospital: se filtra explícitamente por hospital o por usuarios del hospital.
    const where = `se."occurred_at" >= now() - make_interval(hours => $2::int)
      AND (se."tenant_id" = $1 OR (se."tenant_id" IS NULL AND (
            se."user_id" IN (SELECT m."user_id" FROM "memberships" m WHERE m."tenant_id" = $1)
            -- Los bloqueos por límite de intentos se registran sin usuario: se atribuyen por el correo de un miembro del hospital.
            OR lower(se."email") IN (SELECT lower(u."email") FROM "memberships" m JOIN "users" u ON u."id" = m."user_id" WHERE m."tenant_id" = $1))))`
    const [counts, recent, topIps] = await Promise.all([
      this.dataSource.query(
        `SELECT se."event_type", se."outcome", count(*)::int AS n FROM "security_events" se WHERE ${where} GROUP BY 1, 2 ORDER BY 1, 2`,
        [s.tenantId, hours]
      ),
      this.dataSource.query(
        `SELECT se."event_type", se."outcome", se."occurred_at", se."user_id", se."email", se."ip", se."details"->>'reason' AS reason
           FROM "security_events" se WHERE ${where} AND se."outcome" <> 'success' ORDER BY se."occurred_at" DESC LIMIT ${RECENT_SECURITY_EVENTS_LIMIT}`,
        [s.tenantId, hours]
      ),
      this.dataSource.query(
        `SELECT se."ip", count(*)::int AS n FROM "security_events" se WHERE ${where} AND se."outcome" <> 'success' AND se."ip" IS NOT NULL GROUP BY se."ip" ORDER BY n DESC, se."ip" LIMIT 5`,
        [s.tenantId, hours]
      )
    ])
    const rows = counts as Array<{ event_type: string; outcome: string; n: number }>
    const sum = (type: string | null, outcome: string) =>
      rows.filter(r => (!type || r.event_type === type) && r.outcome === outcome).reduce((t, r) => t + int(r.n), 0)
    return {
      available: true,
      windowHours: hours,
      failedSignIns: sum('sign_in', 'failure'),
      blockedSignIns: sum('sign_in', 'blocked'),
      refreshTokenReuse: sum('refresh_reuse', 'blocked') + sum('refresh_reuse', 'failure'),
      successfulSignIns: sum('sign_in', 'success'),
      byEvent: rows.map(r => ({ eventType: r.event_type, outcome: r.outcome, count: int(r.n) })),
      topFailureIps: (topIps as Array<{ ip: string; n: number }>).map(r => ({ ip: r.ip, count: int(r.n) })),
      recentIncidents: (recent as Array<Record<string, unknown>>).map(r => ({
        eventType: r.event_type,
        outcome: r.outcome,
        occurredAt: r.occurred_at,
        userId: r.user_id ?? null,
        email: maskEmail((r.email as string) ?? null),
        ip: r.ip ?? null,
        reason: r.reason ?? null
      }))
    }
  }

  /** Cadena de hashes del hospital, trigger de inmutabilidad, RLS y anclaje externo (anclas de ESTE hospital). */
  async integrity(s: DashboardScope, verifyChain = true): Promise<Json> {
    if (!s.hospitalWide) return unavailable()
    const [triggerRows, rlsRows, totals, anchors, problems] = await Promise.all([
      this.dataSource.query(
        `SELECT t."tgenabled" AS enabled FROM pg_trigger t JOIN pg_class c ON c."oid" = t."tgrelid"
          WHERE c."relname" = 'audit_logs' AND t."tgname" = 'trg_audit_logs_immutable' AND NOT t."tgisinternal"`
      ),
      this.dataSource.query(`SELECT c."relrowsecurity" AS rls FROM pg_class c WHERE c."relname" = 'audit_logs' AND c."relkind" = 'r' LIMIT 1`),
      this.dataSource.query(
        `SELECT count(*)::int AS total, max("chain_seq") AS head_seq, min("timestamp") AS first, max("timestamp") AS last FROM "audit_logs" WHERE "tenant_id" = $1`,
        [s.tenantId]
      ),
      this.dataSource.query(
        `SELECT count(*)::int AS n, max("anchored_at") AS last_at, max("chain_seq") AS last_seq, (array_agg("published_to" ORDER BY "anchored_at" DESC))[1] AS published_to
           FROM "audit_anchors" WHERE "table_name" = 'audit_logs' AND "chain_key" = $1`,
        [s.tenantId]
      ),
      this.dataSource.query(
        `SELECT "anchor_id", "chain_seq", "anchored_at", "problem" FROM audit_anchors_verify() WHERE "table_name" = 'audit_logs' AND "chain_key" = $1`,
        [s.tenantId]
      )
    ])
    let chain: Json = { verified: false }
    if (verifyChain) {
      const [r] = await this.dataSource.query(`SELECT "checked", "first_broken_seq" FROM audit_chain_verify('audit_logs', $1)`, [s.tenantId])
      chain = {
        verified: true,
        checkedRecords: int(r?.checked),
        valid: r?.first_broken_seq === null || r?.first_broken_seq === undefined,
        firstBrokenSeq: r?.first_broken_seq === null ? null : int(r?.first_broken_seq)
      }
    }
    const t = totals[0] ?? {}
    const a = anchors[0] ?? {}
    const anchorProblems = (problems as Array<{ anchor_id: string; chain_seq: string; anchored_at: Date; problem: string }>).map(p => ({
      anchorId: p.anchor_id,
      seq: int(p.chain_seq),
      anchoredAt: p.anchored_at,
      problem: p.problem
    }))
    const headSeq = t.head_seq === null || t.head_seq === undefined ? null : int(t.head_seq)
    const lastSeq = a.last_seq === null || a.last_seq === undefined ? null : int(a.last_seq)
    const trigger = triggerRows[0] as { enabled: string } | undefined
    const chainBroken = chain.verified === true && chain.valid === false
    const status = chainBroken || anchorProblems.length ? 'compromised' : int(a.n) === 0 ? 'unanchored' : 'ok'
    return {
      available: true,
      status,
      totalRecords: int(t.total),
      firstEventAt: t.first ?? null,
      lastEventAt: t.last ?? null,
      chain,
      immutabilityTrigger: { exists: !!trigger, enabled: !!trigger && trigger.enabled !== 'D' },
      rowLevelSecurity: rlsRows[0]?.rls === true,
      anchors: {
        count: int(a.n),
        lastAnchoredAt: a.last_at ?? null,
        lastAnchoredSeq: lastSeq,
        eventsSinceLastAnchor: headSeq !== null && lastSeq !== null ? Math.max(0, headSeq - lastSeq) : headSeq,
        publishedExternally: !!a.published_to,
        problems: anchorProblems
      },
      checkedAt: new Date()
    }
  }
}
