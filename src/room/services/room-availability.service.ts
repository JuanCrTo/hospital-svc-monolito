import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import {
  DEFAULT_ROOM_AVAILABILITY_DAYS,
  MAX_ROOM_AVAILABILITY_DAYS,
  MAX_ROOM_UTILIZATION_DAYS,
  ROOM_BLOCKING_APPOINTMENT_STATUSES,
  ROOM_UTILIZATION_APPOINTMENT_STATUSES
} from '../constants/room.constants'
import { RoomRangeQueryRequestDto, RoomUtilizationQueryRequestDto } from '../dto/request/room-request.dto'
import { RoomActor, RoomAvailability, RoomUtilization, RoomWindow } from '../interfaces/room.interface'

const DAY_MS = 86_400_000
const addDays = (isoDate: string, days: number): string => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const isRealDate = (value: string): boolean => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
const iso = (value: Date | string): string => new Date(value).toISOString()
const pct = (booked: number, available: number): number | null => (available > 0 ? Math.round((booked / available) * 1000) / 10 : null)

interface FacilityClock {
  timezone: string
  today: string
}

/**
 * Franjas libres/ocupadas y ocupación por consultorio. Todo en la fecha y zona horaria LOCAL de la sede (como la reserva):
 * la fecha pedida se interpreta en la zona de la sede y los instantes se convierten con ella (correcto en horario de verano).
 */
@Injectable()
export class RoomAvailabilityService {
  constructor(private readonly dataSource: DataSource) {}

  async availability(roomId: string, query: RoomRangeQueryRequestDto, actor: RoomActor): Promise<RoomAvailability> {
    const [room]: Array<{ status: string }> = await this.dataSource.query('SELECT "status" FROM "rooms" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
      roomId,
      actor.tenantId,
      actor.facilityId
    ])
    if (!room) throw new NotFoundException('Room not found')
    const clock = await this.clock(actor)
    const { from, to } = this.window(query, clock, MAX_ROOM_AVAILABILITY_DAYS)

    const rawWindows: Array<{ schedule_id: string; provider_user_id: string; day: string; starts_at: Date; ends_at: Date }> = await this.dataSource.query(
      `SELECT s."id" AS schedule_id, s."provider_user_id", to_char(d.day, 'YYYY-MM-DD') AS day,
              ((d.day + s."start_time") AT TIME ZONE $5) AS starts_at, ((d.day + s."end_time") AT TIME ZONE $5) AS ends_at
       FROM "provider_schedules" s
       CROSS JOIN LATERAL generate_series($3::date, $4::date, INTERVAL '1 day') AS g(d)
       CROSS JOIN LATERAL (SELECT g.d::date AS day) d
       WHERE s."tenant_id" = $1 AND s."room_id" = $2 AND s."status" = 'active' AND EXTRACT(DOW FROM d.day) = s."weekday"
       ORDER BY d.day, s."start_time"`,
      [actor.tenantId, roomId, from, to, clock.timezone]
    )
    const appointments: Array<{ id: string; provider_user_id: string; status: string; starts_at: Date; ends_at: Date }> = await this.dataSource.query(
      `SELECT "id", "provider_user_id", "status", "starts_at", "ends_at" FROM "appointments"
       WHERE "tenant_id" = $1 AND "room_id" = $2 AND "status" = ANY($3::varchar[])
         AND "starts_at" < (($5::date + 1)::timestamp AT TIME ZONE $6) AND "ends_at" > ($4::date::timestamp AT TIME ZONE $6)
       ORDER BY "starts_at"`,
      [actor.tenantId, roomId, [...ROOM_BLOCKING_APPOINTMENT_STATUSES], from, to, clock.timezone]
    )
    const busyAll = appointments.map(row => ({
      appointmentId: row.id,
      providerId: row.provider_user_id,
      status: row.status,
      startsAt: iso(row.starts_at),
      endsAt: iso(row.ends_at)
    }))

    const now = Date.now()
    const windows: RoomWindow[] = rawWindows.map(row => {
      const start = new Date(row.starts_at).getTime()
      const end = new Date(row.ends_at).getTime()
      const busy = busyAll.filter(item => Date.parse(item.startsAt) < end && Date.parse(item.endsAt) > start)
      // Libre = franja menos citas, solo hacia el futuro y solo si el consultorio está activo.
      const free: Array<{ startsAt: string; endsAt: string }> = []
      if (room.status === 'active') {
        let cursor = Math.max(start, now)
        for (const item of busy) {
          const itemStart = Date.parse(item.startsAt)
          const itemEnd = Date.parse(item.endsAt)
          if (itemStart > cursor) free.push({ startsAt: new Date(cursor).toISOString(), endsAt: new Date(Math.min(itemStart, end)).toISOString() })
          cursor = Math.max(cursor, itemEnd)
        }
        if (cursor < end) free.push({ startsAt: new Date(cursor).toISOString(), endsAt: new Date(end).toISOString() })
      }
      return { scheduleId: row.schedule_id, providerId: row.provider_user_id, date: row.day, startsAt: iso(row.starts_at), endsAt: iso(row.ends_at), busy, free }
    })

    return { roomId, status: room.status, timezone: clock.timezone, from, to, windows, appointments: busyAll }
  }

  /** Horas agendadas vs disponibles (de las agendas activas del consultorio) por semana local (lunes a domingo). */
  async utilization(query: RoomUtilizationQueryRequestDto, actor: RoomActor): Promise<RoomUtilization> {
    const clock = await this.clock(actor)
    const { from, to } = this.window(query, clock, MAX_ROOM_UTILIZATION_DAYS)

    const rooms: Array<{ id: string; code: string; name: string; status: string }> = await this.dataSource.query(
      `SELECT "id", "code", "name", "status" FROM "rooms"
       WHERE "tenant_id" = $1 AND "facility_id" = $2 AND ($3::uuid IS NULL OR "id" = $3::uuid) AND ($4::varchar IS NULL OR "room_type" = $4::varchar)
       ORDER BY "code"`,
      [actor.tenantId, actor.facilityId, query.roomId ?? null, query.roomType ?? null]
    )
    const roomIds = rooms.map(room => room.id)
    const rows: Array<{ room_id: string; week: string; available: string | null; booked: string | null }> = roomIds.length
      ? await this.dataSource.query(
          `WITH days AS (SELECT d::date AS day FROM generate_series($3::date, $4::date, INTERVAL '1 day') AS d),
           avail AS (
             SELECT s."room_id", to_char(date_trunc('week', days.day::timestamp), 'YYYY-MM-DD') AS week,
                    sum(EXTRACT(EPOCH FROM (s."end_time" - s."start_time")) / 60) AS minutes
             FROM "provider_schedules" s JOIN days ON EXTRACT(DOW FROM days.day) = s."weekday"
             WHERE s."tenant_id" = $1 AND s."status" = 'active' AND s."room_id" = ANY($2::uuid[])
             GROUP BY 1, 2
           ),
           booked AS (
             SELECT a."room_id", to_char(date_trunc('week', (a."starts_at" AT TIME ZONE $5)), 'YYYY-MM-DD') AS week,
                    sum(EXTRACT(EPOCH FROM (a."ends_at" - a."starts_at")) / 60) AS minutes
             FROM "appointments" a
             WHERE a."tenant_id" = $1 AND a."room_id" = ANY($2::uuid[]) AND a."status" = ANY($6::varchar[])
               AND (a."starts_at" AT TIME ZONE $5)::date BETWEEN $3::date AND $4::date
             GROUP BY 1, 2
           )
           SELECT coalesce(avail."room_id", booked."room_id") AS room_id, coalesce(avail.week, booked.week) AS week,
                  avail.minutes AS available, booked.minutes AS booked
           FROM avail FULL JOIN booked ON booked."room_id" = avail."room_id" AND booked.week = avail.week
           ORDER BY 2`,
          [actor.tenantId, roomIds, from, to, clock.timezone, [...ROOM_UTILIZATION_APPOINTMENT_STATUSES]]
        )
      : []

    return {
      from,
      to,
      timezone: clock.timezone,
      rooms: rooms.map(room => {
        const weeks = rows
          .filter(row => row.room_id === room.id)
          .map(row => {
            const availableMinutes = Math.round(Number(row.available ?? 0))
            const bookedMinutes = Math.round(Number(row.booked ?? 0))
            return { weekStart: row.week, availableMinutes, bookedMinutes, utilizationPct: pct(bookedMinutes, availableMinutes) }
          })
        const availableMinutes = weeks.reduce((sum, week) => sum + week.availableMinutes, 0)
        const bookedMinutes = weeks.reduce((sum, week) => sum + week.bookedMinutes, 0)
        return { roomId: room.id, code: room.code, name: room.name, status: room.status, weeks, totals: { availableMinutes, bookedMinutes, utilizationPct: pct(bookedMinutes, availableMinutes) } }
      })
    }
  }

  private async clock(actor: RoomActor): Promise<FacilityClock> {
    const [row]: Array<{ timezone: string; today: string }> = await this.dataSource.query(
      `SELECT "timezone", to_char((now() AT TIME ZONE "timezone")::date, 'YYYY-MM-DD') AS today FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2`,
      [actor.facilityId, actor.tenantId]
    )
    if (!row) throw new NotFoundException('Facility not found')
    return row
  }

  private window(query: RoomRangeQueryRequestDto, clock: FacilityClock, maxDays: number): { from: string; to: string } {
    const from = query.from ?? clock.today
    if (!isRealDate(from) || (query.to !== undefined && !isRealDate(query.to))) throw new BadRequestException('from and to must be valid dates (YYYY-MM-DD)')
    const to = query.to ?? addDays(from, DEFAULT_ROOM_AVAILABILITY_DAYS)
    if (!isRealDate(to)) throw new BadRequestException('from and to must be valid dates (YYYY-MM-DD)')
    const days = (Date.parse(to) - Date.parse(from)) / DAY_MS
    if (days < 0) throw new BadRequestException('from must not be after to')
    if (days > maxDays) throw new BadRequestException(`The window cannot exceed ${maxDays} days`)
    return { from, to }
  }
}
