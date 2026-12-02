import { BadRequestException, ConflictException } from '@nestjs/common'
import { ABSENCE_NOVELTY_TYPES, BookingPolicy, bookingPolicy } from './portal-booking.constants'

/**
 * Reglas de calendario del portal (anticipación, festivos y ausencias del profesional), compartidas por el asistente de
 * autoagendamiento y por las rutas antiguas de reservar/reprogramar del portal, para que ningún camino se las salte.
 */
export const DAY_MS = 86_400_000
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10)
export const addDays = (day: string, n: number): string => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS))

const dayFormatters = new Map<string, Intl.DateTimeFormat>()
/** Fecha local (YYYY-MM-DD) de un instante en la zona de la sede. */
export const localDay = (instant: Date, timezone: string): string => {
  let formatter = dayFormatters.get(timezone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    dayFormatters.set(timezone, formatter)
  }
  return formatter.format(instant)
}

/** Festivos del hospital (los mismos que usa el módulo de turnos). */
export const HOLIDAYS_SQL = `
  SELECT to_char("holiday_date", 'YYYY-MM-DD') AS "day" FROM "shift_holidays"
  WHERE "tenant_id" = $1 AND "holiday_date" BETWEEN $2::date AND $3::date
`

/**
 * Días en que el profesional está ausente, con la MISMA regla que bloquea turnos: licencia, vacaciones o suspensión
 * vigente (abierta hasta un reintegro posterior) o fuera de su contrato (antes del ingreso / después del retiro).
 */
export const ABSENCES_SQL = `
  SELECT e."user_id"::text AS "user_id", to_char(d::date, 'YYYY-MM-DD') AS "day"
  FROM "employees" e
  CROSS JOIN LATERAL generate_series($3::date, $4::date, INTERVAL '1 day') AS d
  WHERE e."tenant_id" = $1 AND e."user_id" = ANY($2::uuid[])
    AND (
      d::date < e."hire_date"
      OR (e."termination_date" IS NOT NULL AND d::date > e."termination_date")
      OR EXISTS (
        SELECT 1 FROM "employee_novelties" n
        WHERE n."tenant_id" = e."tenant_id" AND n."employee_id" = e."id"
          AND n."type" = ANY($5::varchar[]) AND n."start_date" IS NOT NULL
          AND n."start_date" <= d::date
          AND (n."end_date" >= d::date
               OR (n."end_date" IS NULL AND NOT EXISTS (
                    SELECT 1 FROM "employee_novelties" r
                    WHERE r."employee_id" = n."employee_id" AND r."type" = 'reintegro' AND r."created_at" > n."created_at"
                      AND COALESCE(r."start_date", r."created_at"::date) <= d::date)))
      )
    )
`

type Query = (sql: string, params: unknown[]) => Promise<any[]>

export function withinLead(startsAt: Date, policy: BookingPolicy): boolean {
  const now = Date.now()
  return startsAt.getTime() >= now + policy.minLeadMinutes * 60_000 && startsAt.getTime() <= now + policy.maxLeadDays * DAY_MS
}

/** Claves `user_id|día` (y `*|día` para festivos) que no se ofrecen. */
export async function blockedDays(query: Query, tenantId: string, providerIds: string[], from: string, to: string): Promise<Set<string>> {
  const blocked = new Set<string>()
  if (providerIds.length === 0) return blocked
  const [holidays, absences]: [Array<{ day: string }>, Array<{ user_id: string; day: string }>] = await Promise.all([
    query(HOLIDAYS_SQL, [tenantId, from, to]),
    query(ABSENCES_SQL, [tenantId, providerIds, from, to, [...ABSENCE_NOVELTY_TYPES]])
  ])
  holidays.forEach(h => blocked.add(`*|${h.day}`))
  absences.forEach(a => blocked.add(`${a.user_id}|${a.day}`))
  return blocked
}

export function isBlocked(blocked: Set<string>, providerId: string, startsAt: Date, timezone: string): boolean {
  const day = localDay(startsAt, timezone)
  return blocked.has(`*|${day}`) || blocked.has(`${providerId}|${day}`)
}

/** Valida que el paciente pueda tomar ese horario desde el portal (anticipación, festivo, ausencia). Lanza 400/409/404. */
export async function assertPortalCalendar(
  query: Query,
  input: { tenantId: string; providerId: string; facilityId: string; startsAt: Date },
  policy: BookingPolicy = bookingPolicy()
): Promise<void> {
  if (!withinLead(input.startsAt, policy)) {
    throw new BadRequestException(
      `Las citas en línea se agendan con al menos ${policy.minLeadMinutes} minutos y como máximo ${policy.maxLeadDays} días de anticipación`
    )
  }
  const rows: Array<{ timezone: string }> = await query(`SELECT "timezone" FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2`, [
    input.facilityId,
    input.tenantId
  ])
  if (!rows.length) throw new BadRequestException('Sede no válida')
  const day = localDay(input.startsAt, rows[0].timezone)
  const blocked = await blockedDays(query, input.tenantId, [input.providerId], day, day)
  if (isBlocked(blocked, input.providerId, input.startsAt, rows[0].timezone)) {
    throw new ConflictException('El profesional no atiende ese día (festivo o ausencia). Elige otra fecha.')
  }
}
