import { BadRequestException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DEFAULT_USAGE_MAX_RANGE_DAYS, DEFAULT_USAGE_RANGE_DAYS, MAX_USAGE_MODULES } from '../constants/admin-dashboard.constants'
import { DashboardActor, DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { int } from '../utils/number.util'

const DAY_MS = 86_400_000

/** Uso por módulo: actividad de la bitácora (tipo de recurso) por día, en la zona horaria de la sede activa. */
@Injectable()
export class AdminUsageService {
  constructor(private readonly dataSource: DataSource) {}

  maxRangeDays(): number {
    const configured = Number(process.env.ADMIN_DASHBOARD_MAX_RANGE_DAYS)
    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_USAGE_MAX_RANGE_DAYS
  }

  private parse(value: string, label: string): number {
    const time = Date.parse(`${value}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
      throw new BadRequestException(`${label} no es una fecha válida (AAAA-MM-DD)`)
    }
    return time
  }

  private async timezone(actor: DashboardActor): Promise<string> {
    if (!actor.facilityId) return 'UTC'
    const [r] = await this.dataSource.query(`SELECT "timezone" FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2`, [
      actor.facilityId,
      actor.tenantId
    ])
    return r?.timezone ?? 'UTC'
  }

  async usage(s: DashboardScope, actor: DashboardActor, from?: string, to?: string): Promise<Json> {
    const tz = await this.timezone(actor)
    const [today] = await this.dataSource.query(`SELECT ((now() AT TIME ZONE $1)::date)::text AS d`, [tz])
    const end = to ?? today.d
    const start = from ?? new Date(this.parse(end, 'La fecha final') - (DEFAULT_USAGE_RANGE_DAYS - 1) * DAY_MS).toISOString().slice(0, 10)
    const a = this.parse(start, 'La fecha inicial')
    const b = this.parse(end, 'La fecha final')
    if (b < a) throw new BadRequestException('La fecha final no puede ser anterior a la inicial')
    const days = Math.round((b - a) / DAY_MS) + 1
    if (days > this.maxRangeDays()) throw new BadRequestException(`El rango abarca ${days} días y el máximo permitido es ${this.maxRangeDays()}`)

    const rows: Array<{ day: string; module: string; n: number }> = await this.dataSource.query(
      `SELECT ((a."timestamp" AT TIME ZONE $5)::date)::text AS day, a."resource_type" AS module, count(*)::int AS n
         FROM "audit_logs" a
        WHERE a."tenant_id" = $1
          AND a."timestamp" >= (($3::date)::timestamp AT TIME ZONE $5) AND a."timestamp" < (($4::date + 1)::timestamp AT TIME ZONE $5)
          AND ($6::boolean OR a."facility_id" = ANY($2::uuid[]))
        GROUP BY 1, 2`,
      [s.tenantId, s.facilityIds, start, end, tz, s.hospitalWide]
    )
    const [actors] = await this.dataSource.query(
      `SELECT count(DISTINCT a."actor_user_id")::int AS n FROM "audit_logs" a
        WHERE a."tenant_id" = $1 AND a."timestamp" >= (($3::date)::timestamp AT TIME ZONE $5) AND a."timestamp" < (($4::date + 1)::timestamp AT TIME ZONE $5)
          AND ($6::boolean OR a."facility_id" = ANY($2::uuid[]))`,
      [s.tenantId, s.facilityIds, start, end, tz, s.hospitalWide]
    )
    const byModule = new Map<string, { total: number; days: Record<string, number> }>()
    const byDay = new Map<string, number>()
    for (const r of rows) {
      const m = byModule.get(r.module) ?? { total: 0, days: {} }
      m.total += int(r.n)
      m.days[r.day] = int(r.n)
      byModule.set(r.module, m)
      byDay.set(r.day, (byDay.get(r.day) ?? 0) + int(r.n))
    }
    const ordered = [...byModule.entries()].sort((x, y) => y[1].total - x[1].total || x[0].localeCompare(y[0]))
    return {
      from: start,
      to: end,
      timezone: tz,
      totalEvents: [...byDay.values()].reduce((t, n) => t + n, 0),
      activeUsers: int(actors?.n),
      byDay: [...byDay.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([day, events]) => ({ day, events })),
      modules: ordered.slice(0, MAX_USAGE_MODULES).map(([module, v]) => ({ module, events: v.total, byDay: v.days })),
      omittedModules: Math.max(0, ordered.length - MAX_USAGE_MODULES)
    }
  }
}
