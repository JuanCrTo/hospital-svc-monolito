import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { SHIFT_DEFAULTS, SHIFT_MAX_REPORT_DAYS } from '../constants/shift.constants'
import { ShiftReportQueryRequestDto } from '../dto/request/shift-settings-request.dto'
import { ShiftActor } from '../interfaces/shift.interface'
import { assertDate, daysBetween, rowsOf } from '../utils/shift.util'

export interface CoverageShiftItem {
  templateId: string
  code: string
  name: string
  startTime: string
  endTime: string
  required: number
  assigned: number
  deficit: number
  status: 'ok' | 'deficit'
}
export interface CoverageDay {
  date: string
  shifts: CoverageShiftItem[]
}
export interface CoverageResponse {
  from: string
  to: string
  facilityId: string
  departmentId: string | null
  totalRequired: number
  totalAssigned: number
  totalDeficit: number
  deficitCount: number
  days: CoverageDay[]
}

export interface HoursBreakdown {
  totalHours: number
  ordinaryDayHours: number
  ordinaryNightHours: number
  holidayDayHours: number
  holidayNightHours: number
}
export interface WorkedHoursEmployee {
  employeeId: string
  employeeCode: string
  employeeName: string
  scheduled: HoursBreakdown
  completed: HoursBreakdown
  absentHours: number
}
export interface WorkedHoursResponse {
  from: string
  to: string
  timezoneBasis: string
  nightStart: string
  nightEnd: string
  employees: WorkedHoursEmployee[]
}

const hours = (minutes: number): number => Math.round((minutes / 60) * 100) / 100
const empty = () => ({ ordDay: 0, ordNight: 0, holDay: 0, holNight: 0 })
const toBreakdown = (m: ReturnType<typeof empty>): HoursBreakdown => ({
  totalHours: hours(m.ordDay + m.ordNight + m.holDay + m.holNight),
  ordinaryDayHours: hours(m.ordDay),
  ordinaryNightHours: hours(m.ordNight),
  holidayDayHours: hours(m.holDay),
  holidayNightHours: hours(m.holNight)
})

/** Cobertura (requerido vs asignado) y horas programadas/cumplidas (punto de integración con nómina). */
@Injectable()
export class ShiftReportService {
  constructor(private readonly dataSource: DataSource) {}

  async coverage(query: ShiftReportQueryRequestDto, actor: ShiftActor): Promise<CoverageResponse> {
    if (!actor.facilityId) throw new ForbiddenException('Facility context required')
    this.assertRange(query.from, query.to)
    const rows = rowsOf<{
      date: string
      template_id: string
      code: string
      name: string
      start_time: string
      end_time: string
      required: number
      assigned: string
    }>(
      await this.dataSource.query(
        `SELECT to_char(d.day::date, 'YYYY-MM-DD') AS date, t."id" AS template_id, t."code", t."name", t."start_time"::text AS start_time, t."end_time"::text AS end_time,
                t."min_staff" AS required,
                (SELECT count(*) FROM "shift_assignments" a WHERE a."tenant_id" = t."tenant_id" AND a."facility_id" = $2 AND a."template_id" = t."id"
                    AND a."shift_date" = d.day::date AND a."status" IN ('planned','confirmed','completed')
                    AND ($3::uuid IS NULL OR a."department_id" = $3))::text AS assigned
           FROM generate_series($4::timestamp, $5::timestamp, interval '1 day') AS d(day)
           CROSS JOIN "shift_templates" t
          WHERE t."tenant_id" = $1 AND t."status" = 'active' AND (t."facility_id" IS NULL OR t."facility_id" = $2)
            AND ($3::uuid IS NULL OR t."department_id" IS NULL OR t."department_id" = $3)
          ORDER BY d.day, t."start_time", t."code"`,
        [actor.tenantId, actor.facilityId, query.departmentId ?? null, query.from, query.to]
      )
    )
    const days = new Map<string, CoverageDay>()
    let totalRequired = 0
    let totalAssigned = 0
    let totalDeficit = 0
    let deficitCount = 0
    for (const row of rows) {
      const assigned = Number(row.assigned)
      const deficit = Math.max(row.required - assigned, 0)
      totalRequired += row.required
      totalAssigned += Math.min(assigned, row.required)
      totalDeficit += deficit
      if (deficit > 0) deficitCount++
      const day = days.get(row.date) ?? { date: row.date, shifts: [] }
      day.shifts.push({
        templateId: row.template_id,
        code: row.code,
        name: row.name,
        startTime: row.start_time.slice(0, 5),
        endTime: row.end_time.slice(0, 5),
        required: row.required,
        assigned,
        deficit,
        status: deficit > 0 ? 'deficit' : 'ok'
      })
      days.set(row.date, day)
    }
    return {
      from: query.from,
      to: query.to,
      facilityId: actor.facilityId,
      departmentId: query.departmentId ?? null,
      totalRequired,
      totalAssigned,
      totalDeficit,
      deficitCount,
      days: [...days.values()]
    }
  }

  /**
   * Horas por empleado en el periodo (por la fecha local de INICIO del turno en la sede). Cada minuto se clasifica en la zona de la sede:
   * nocturno según la franja configurada y dominical/festivo según domingo o `shift_holidays`. No incluye recargos ni valores: solo horas separables.
   */
  async workedHours(query: ShiftReportQueryRequestDto, actor: ShiftActor): Promise<WorkedHoursResponse> {
    this.assertRange(query.from, query.to)
    const settings = rowsOf<{ night_start: string; night_end: string }>(
      await this.dataSource.query(
        `SELECT "night_start"::text AS night_start, "night_end"::text AS night_end FROM "shift_settings" WHERE "tenant_id" = $1`,
        [actor.tenantId]
      )
    )[0]
    const nightStart = settings?.night_start?.slice(0, 5) ?? SHIFT_DEFAULTS.nightStart
    const nightEnd = settings?.night_end?.slice(0, 5) ?? SHIFT_DEFAULTS.nightEnd
    const rows = rowsOf<{
      employee_id: string
      employee_code: string
      employee_name: string
      status: string
      ord_day: string
      ord_night: string
      hol_day: string
      hol_night: string
    }>(
      await this.dataSource.query(
        `WITH cfg AS (SELECT $5::time AS ns, $6::time AS ne),
         s AS (
           SELECT a."id", a."employee_id", a."status", a."starts_at", a."ends_at", f."timezone" AS tz
             FROM "shift_assignments" a JOIN "facilities" f ON f."id" = a."facility_id"
            WHERE a."tenant_id" = $1 AND a."status" IN ('planned','confirmed','completed','absent')
              AND a."shift_date" BETWEEN $2::date AND $3::date
              AND ($4::uuid IS NULL OR a."employee_id" = $4) AND ($7::uuid IS NULL OR a."facility_id" = $7) AND ($8::uuid IS NULL OR a."department_id" = $8)
         ), m AS (
           SELECT s."employee_id", s."status", (g AT TIME ZONE s.tz) AS lt
             FROM s CROSS JOIN LATERAL generate_series(s."starts_at", s."ends_at" - interval '1 minute', interval '1 minute') AS g
         ), c AS (
           SELECT m."employee_id", m."status",
                  (CASE WHEN (SELECT ns FROM cfg) < (SELECT ne FROM cfg) THEN (m.lt::time >= (SELECT ns FROM cfg) AND m.lt::time < (SELECT ne FROM cfg))
                        ELSE (m.lt::time >= (SELECT ns FROM cfg) OR m.lt::time < (SELECT ne FROM cfg)) END) AS night,
                  (extract(dow FROM m.lt) = 0 OR m.lt::date IN (SELECT "holiday_date" FROM "shift_holidays" WHERE "tenant_id" = $1)) AS holiday
             FROM m
         )
         SELECT c."employee_id", e."employee_code", e."first_name" || ' ' || e."last_name" AS employee_name, c."status",
                count(*) FILTER (WHERE NOT holiday AND NOT night)::text AS ord_day, count(*) FILTER (WHERE NOT holiday AND night)::text AS ord_night,
                count(*) FILTER (WHERE holiday AND NOT night)::text AS hol_day, count(*) FILTER (WHERE holiday AND night)::text AS hol_night
           FROM c JOIN "employees" e ON e."id" = c."employee_id"
          GROUP BY c."employee_id", e."employee_code", e."first_name", e."last_name", c."status"
          ORDER BY e."last_name", e."first_name"`,
        [actor.tenantId, query.from, query.to, query.employeeId ?? null, nightStart, nightEnd, query.facilityId ?? null, query.departmentId ?? null]
      )
    )
    const byEmployee = new Map<
      string,
      { code: string; name: string; scheduled: ReturnType<typeof empty>; completed: ReturnType<typeof empty>; absent: number }
    >()
    for (const row of rows) {
      const entry = byEmployee.get(row.employee_id) ?? {
        code: row.employee_code,
        name: row.employee_name,
        scheduled: empty(),
        completed: empty(),
        absent: 0
      }
      const m = { ordDay: Number(row.ord_day), ordNight: Number(row.ord_night), holDay: Number(row.hol_day), holNight: Number(row.hol_night) }
      if (row.status === 'absent') entry.absent += m.ordDay + m.ordNight + m.holDay + m.holNight
      else {
        for (const bucket of row.status === 'completed' ? [entry.scheduled, entry.completed] : [entry.scheduled]) {
          bucket.ordDay += m.ordDay
          bucket.ordNight += m.ordNight
          bucket.holDay += m.holDay
          bucket.holNight += m.holNight
        }
      }
      byEmployee.set(row.employee_id, entry)
    }
    return {
      from: query.from,
      to: query.to,
      timezoneBasis: 'facility',
      nightStart,
      nightEnd,
      employees: [...byEmployee.entries()].map(([employeeId, e]) => ({
        employeeId,
        employeeCode: e.code,
        employeeName: e.name,
        scheduled: toBreakdown(e.scheduled),
        completed: toBreakdown(e.completed),
        absentHours: hours(e.absent)
      }))
    }
  }

  private assertRange(from: string, to: string): void {
    assertDate(from, 'from')
    assertDate(to, 'to')
    const span = daysBetween(from, to)
    if (span < 0) throw new BadRequestException('to must not precede from')
    if (span >= SHIFT_MAX_REPORT_DAYS) throw new BadRequestException(`The range cannot exceed ${SHIFT_MAX_REPORT_DAYS} days`)
  }
}
