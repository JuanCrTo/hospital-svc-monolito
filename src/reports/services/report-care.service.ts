import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { Json, ReportScope } from '../interfaces/report.interface'
import { num, pct } from '../utils/csv.util'
import { args, inRange } from '../utils/sql.util'

type Row = Record<string, string | null>

/** Indicadores asistenciales: citas y no-show, ocupación de consultorios y camas, TAT de laboratorio. */
@Injectable()
export class ReportCareService {
  constructor(private readonly dataSource: DataSource) {}

  async build(scope: ReportScope): Promise<Json> {
    const [appointments, rooms, beds, lab] = await Promise.all([this.appointments(scope), this.rooms(scope), this.beds(scope), this.lab(scope)])
    return { appointments, rooms, beds, lab }
  }

  async appointments(s: ReportScope): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT a."status", count(*)::text AS n FROM "appointments" a JOIN "facilities" f ON f."id" = a."facility_id"
        WHERE a."tenant_id" = $1 AND a."facility_id" = ANY($2::uuid[]) AND ${inRange('a."starts_at"')} GROUP BY a."status"`,
      args(s)
    )
    const by: Record<string, number> = { scheduled: 0, checked_in: 0, completed: 0, cancelled: 0, no_show: 0 }
    for (const r of rows) by[String(r.status)] = Number(r.n)
    const total = Object.values(by).reduce((a, b) => a + b, 0)
    const considered = total - by.cancelled
    return { total, byStatus: by, noShowRatePct: pct(by.no_show, considered), cancellationRatePct: pct(by.cancelled, total) }
  }

  async rooms(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT
         (SELECT COALESCE(sum(extract(epoch FROM a."ends_at" - a."starts_at")) / 60, 0)
            FROM "appointments" a JOIN "facilities" f ON f."id" = a."facility_id"
           WHERE a."tenant_id" = $1 AND a."facility_id" = ANY($2::uuid[]) AND a."room_id" IS NOT NULL AND a."status" <> 'cancelled' AND ${inRange('a."starts_at"')})::text AS booked_minutes,
         (SELECT COALESCE(sum(extract(epoch FROM ps."end_time" - ps."start_time") / 60 * d.n), 0)
            FROM "provider_schedules" ps
            CROSS JOIN LATERAL (SELECT count(*) AS n FROM generate_series($3::date, $4::date, interval '1 day') g WHERE extract(dow FROM g) = ps."weekday") d
           WHERE ps."tenant_id" = $1 AND ps."facility_id" = ANY($2::uuid[]) AND ps."status" = 'active' AND ps."room_id" IS NOT NULL)::text AS available_minutes`,
      args(s)
    )
    const booked = num(r.booked_minutes)
    const available = num(r.available_minutes)
    return { bookedMinutes: booked, availableMinutes: available, occupancyPct: pct(booked, available) }
  }

  async beds(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `WITH win AS (
         SELECT ($3::date)::timestamp AT TIME ZONE f."timezone" AS s, (($4::date + 1)::timestamp AT TIME ZONE f."timezone") AS e, f."id" AS facility_id
           FROM "facilities" f WHERE f."id" = ANY($2::uuid[])),
       used AS (
         SELECT COALESCE(sum(extract(epoch FROM least(COALESCE(ba."released_at", w.e), w.e) - greatest(ba."assigned_at", w.s)) / 86400), 0) AS bed_days
           FROM "bed_assignments" ba JOIN win w ON w.facility_id = ba."facility_id"
          WHERE ba."tenant_id" = $1 AND ba."assigned_at" < w.e AND COALESCE(ba."released_at", w.e) > w.s)
       SELECT (SELECT bed_days FROM used)::text AS bed_days,
              (SELECT count(*) FROM "beds" WHERE "tenant_id" = $1 AND "facility_id" = ANY($2::uuid[]))::text AS beds,
              ($4::date - $3::date + 1)::text AS days`,
      args(s)
    )
    const snapshot: Row[] = await this.dataSource.query(
      `SELECT "status", count(*)::text AS n FROM "beds" WHERE "tenant_id" = $1 AND "facility_id" = ANY($2::uuid[]) GROUP BY "status"`,
      [s.tenantId, s.facilityIds]
    )
    const bedDays = num(r.bed_days)
    const available = Number(r.beds) * Number(r.days)
    return {
      totalBeds: Number(r.beds),
      occupiedBedDays: bedDays,
      availableBedDays: available,
      occupancyPct: pct(bedDays, available),
      currentByStatus: Object.fromEntries(snapshot.map(x => [x.status, Number(x.n)]))
    }
  }

  async lab(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT count(*)::text AS processed,
              avg(extract(epoch FROM sp."processed_at" - sp."collected_at") / 3600)::text AS avg_h,
              percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM sp."processed_at" - sp."collected_at") / 3600)::text AS p90_h,
              count(*) FILTER (WHERE t."tat_hours" IS NOT NULL)::text AS with_target,
              count(*) FILTER (WHERE t."tat_hours" IS NOT NULL AND extract(epoch FROM sp."processed_at" - sp."collected_at") / 3600 <= t."tat_hours")::text AS within_target
         FROM "lab_specimens" sp JOIN "facilities" f ON f."id" = sp."facility_id" LEFT JOIN "lab_tests" t ON t."id" = sp."test_id"
        WHERE sp."tenant_id" = $1 AND sp."facility_id" = ANY($2::uuid[]) AND sp."status" = 'procesada' AND sp."collected_at" IS NOT NULL AND ${inRange('sp."processed_at"')}`,
      args(s)
    )
    const [rej]: Row[] = await this.dataSource.query(
      `SELECT count(*)::text AS n FROM "lab_specimens" sp JOIN "facilities" f ON f."id" = sp."facility_id"
        WHERE sp."tenant_id" = $1 AND sp."facility_id" = ANY($2::uuid[]) AND sp."status" = 'rechazada' AND ${inRange('sp."rejected_at"')}`,
      args(s)
    )
    return {
      processedSpecimens: Number(r.processed),
      avgTatHours: r.avg_h === null ? null : num(r.avg_h),
      p90TatHours: r.p90_h === null ? null : num(r.p90_h),
      withinTargetPct: pct(Number(r.within_target), Number(r.with_target)),
      rejectedSpecimens: Number(rej.n)
    }
  }
}
