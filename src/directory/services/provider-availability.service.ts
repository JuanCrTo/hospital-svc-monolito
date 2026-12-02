import { BadRequestException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { BLOCKING_APPOINTMENT_STATUSES, DEFAULT_AVAILABILITY_DAYS, MAX_AVAILABILITY_DAYS } from '../constants/directory.constants'
import { AvailabilityQuery, AvailableSlotRow } from '../interfaces/directory.interface'
import { ProviderAvailabilityResponseDto } from '../dto/response/available-slot-response.dto'
import { mapAvailableSlot } from '../mapper/directory-response.mapper'

/**
 * Cupos libres a partir de las agendas (`provider_schedules`), con las MISMAS reglas que la reserva:
 * - los días se cuentan en la fecha local de CADA sede (si no se pide `from`, "hoy" es el de la sede, no el del servidor);
 * - la cuadrícula sale de la agenda y se convierte a instante con la zona horaria de la sede (correcto en horario de verano);
 * - solo sedes activas en las que el profesional tiene membresía y asignación activas (si no, la reserva fallaría);
 * - se descuentan las citas que ocupan al profesional en cualquier sede del hospital y los cupos ya pasados;
 * - si la agenda usa un consultorio, el cupo solo se ofrece si el consultorio está activo y libre en ese horario.
 */
const AVAILABLE_SLOTS_SQL = `
  WITH sched AS (
    SELECT s."id", s."facility_id", s."room_id", s."weekday", s."start_time", s."end_time", s."slot_minutes",
           f."name" AS facility_name, f."timezone",
           (now() AT TIME ZONE f."timezone")::date AS local_today
    FROM "provider_schedules" s
    JOIN "facilities" f ON f."id" = s."facility_id" AND f."status" = 'active'
    JOIN "memberships" m ON m."user_id" = s."provider_user_id" AND m."tenant_id" = s."tenant_id" AND m."status" = 'active'
    JOIN "facility_assignments" fa ON fa."membership_id" = m."id" AND fa."facility_id" = s."facility_id" AND fa."status" = 'active'
    WHERE s."tenant_id" = $1
      AND s."provider_user_id" = $2
      AND s."status" = 'active'
      AND ($5::uuid IS NULL OR s."facility_id" = $5::uuid)
  ),
  days AS (
    SELECT sched.*, d::date AS day
    FROM sched
    CROSS JOIN LATERAL generate_series(
      COALESCE($3::date, sched.local_today),
      COALESCE($4::date, COALESCE($3::date, sched.local_today) + $7::int),
      INTERVAL '1 day'
    ) AS d
    WHERE EXTRACT(DOW FROM d) = sched."weekday"
  ),
  slots AS (
    SELECT days."id" AS schedule_id, days."facility_id", days."room_id", days.facility_name, days."timezone",
           gs AS local_start, make_interval(mins => days."slot_minutes") AS slot_length
    FROM days
    CROSS JOIN LATERAL generate_series(
      days.day + days."start_time",
      days.day + days."end_time" - make_interval(mins => days."slot_minutes"),
      make_interval(mins => days."slot_minutes")
    ) AS gs
  )
  SELECT slots.schedule_id,
         slots.facility_id,
         slots.facility_name,
         slots.timezone,
         (slots.local_start AT TIME ZONE slots.timezone) AS starts_at,
         ((slots.local_start + slots.slot_length) AT TIME ZONE slots.timezone) AS ends_at
  FROM slots
  WHERE (slots.local_start AT TIME ZONE slots.timezone) > now()
    AND NOT EXISTS (
      SELECT 1 FROM "appointments" a
      WHERE a."tenant_id" = $1
        AND a."provider_user_id" = $2
        AND a."status" = ANY($6::varchar[])
        AND a."starts_at" < ((slots.local_start + slots.slot_length) AT TIME ZONE slots.timezone)
        AND a."ends_at" > (slots.local_start AT TIME ZONE slots.timezone)
    )
    AND (
      slots."room_id" IS NULL
      OR (
        EXISTS (SELECT 1 FROM "rooms" r WHERE r."id" = slots."room_id" AND r."status" = 'active')
        AND NOT EXISTS (
          SELECT 1 FROM "appointments" ar
          WHERE ar."tenant_id" = $1
            AND ar."room_id" = slots."room_id"
            AND ar."status" = ANY($6::varchar[])
            AND ar."starts_at" < ((slots.local_start + slots.slot_length) AT TIME ZONE slots.timezone)
            AND ar."ends_at" > (slots.local_start AT TIME ZONE slots.timezone)
        )
      )
    )
  ORDER BY starts_at ASC
`

/** "Hoy" local de las sedes consultadas (para informar la ventana usada cuando no se pide `from`). */
const LOCAL_TODAY_SQL = `
  SELECT to_char(min((now() AT TIME ZONE f."timezone")::date), 'YYYY-MM-DD') AS "today"
  FROM "facilities" f
  WHERE f."tenant_id" = $1 AND f."status" = 'active' AND ($2::uuid IS NULL OR f."id" = $2::uuid)
`

const DAY_MS = 86_400_000
const addDays = (isoDate: string, days: number): string => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

@Injectable()
export class ProviderAvailabilityService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Valida la ventana pedida. Sin `from`, el inicio es el "hoy" local de cada sede (se resuelve en la consulta),
   * nunca la fecha UTC del servidor.
   */
  resolveWindow(from?: string, to?: string): { fromDate: string | null; toDate: string | null } {
    const fromDate = from ? from.slice(0, 10) : null
    const toDate = to ? to.slice(0, 10) : fromDate ? addDays(fromDate, DEFAULT_AVAILABILITY_DAYS) : null
    if (fromDate && toDate) {
      const days = (Date.parse(toDate) - Date.parse(fromDate)) / DAY_MS
      if (days < 0) throw new BadRequestException('from must be before to')
      if (days > MAX_AVAILABILITY_DAYS) throw new BadRequestException(`The availability window cannot exceed ${MAX_AVAILABILITY_DAYS} days`)
    }
    return { fromDate, toDate }
  }

  async findAvailableSlots(query: AvailabilityQuery): Promise<ProviderAvailabilityResponseDto> {
    const [{ today }]: Array<{ today: string | null }> = await this.dataSource.query(LOCAL_TODAY_SQL, [query.tenantId, query.facilityId ?? null])
    const fromDate = query.fromDate ?? today ?? new Date().toISOString().slice(0, 10)
    // Solo `to` sin `from`: la ventana no puede pasar del máximo contado desde hoy local.
    let toDate = query.toDate
    if (toDate && !query.fromDate) {
      const days = (Date.parse(toDate) - Date.parse(fromDate)) / DAY_MS
      if (days < 0) throw new BadRequestException('to must not be before today')
      if (days > MAX_AVAILABILITY_DAYS) throw new BadRequestException(`The availability window cannot exceed ${MAX_AVAILABILITY_DAYS} days`)
    }
    toDate = toDate ?? addDays(fromDate, DEFAULT_AVAILABILITY_DAYS)

    const rows: AvailableSlotRow[] = await this.dataSource.query(AVAILABLE_SLOTS_SQL, [
      query.tenantId,
      query.providerUserId,
      query.fromDate,
      query.toDate,
      query.facilityId ?? null,
      [...BLOCKING_APPOINTMENT_STATUSES],
      DEFAULT_AVAILABILITY_DAYS
    ])

    return {
      providerId: query.providerUserId,
      from: fromDate,
      to: toDate,
      slots: rows.map(mapAvailableSlot)
    }
  }
}
