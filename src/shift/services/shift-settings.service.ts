import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { SHIFT_DEFAULTS } from '../constants/shift.constants'
import { CreateShiftHolidayRequestDto, UpdateShiftSettingsRequestDto } from '../dto/request/shift-settings-request.dto'
import { ShiftActor } from '../interfaces/shift.interface'
import { assertDate, rowsOf } from '../utils/shift.util'

export interface ShiftSettingsView {
  minRestMinutes: number
  maxWeeklyMinutes: number
  nightStart: string
  nightEnd: string
  isDefault: boolean
}

/** Parámetros de turnos por hospital (descanso, tope semanal, franja nocturna) y festivos para el cálculo de horas. */
@Injectable()
export class ShiftSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async get(actor: ShiftActor): Promise<ShiftSettingsView> {
    const row = rowsOf(
      await this.dataSource.query(
        `SELECT "min_rest_minutes", "max_weekly_minutes", "night_start"::text AS night_start, "night_end"::text AS night_end FROM "shift_settings" WHERE "tenant_id" = $1`,
        [actor.tenantId]
      )
    )[0]
    if (!row) return { ...SHIFT_DEFAULTS, isDefault: true }
    return {
      minRestMinutes: row.min_rest_minutes,
      maxWeeklyMinutes: row.max_weekly_minutes,
      nightStart: String(row.night_start).slice(0, 5),
      nightEnd: String(row.night_end).slice(0, 5),
      isDefault: false
    }
  }

  async update(dto: UpdateShiftSettingsRequestDto, actor: ShiftActor): Promise<ShiftSettingsView> {
    const before = await this.get(actor)
    const next = {
      minRestMinutes: dto.minRestMinutes ?? before.minRestMinutes,
      maxWeeklyMinutes: dto.maxWeeklyMinutes ?? before.maxWeeklyMinutes,
      nightStart: dto.nightStart ?? before.nightStart,
      nightEnd: dto.nightEnd ?? before.nightEnd
    }
    if (next.nightStart === next.nightEnd) throw new BadRequestException('nightStart and nightEnd must differ')
    await this.auditService.audited(
      async manager => {
        await manager.query(
          `INSERT INTO "shift_settings" ("tenant_id","min_rest_minutes","max_weekly_minutes","night_start","night_end","updated_by")
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT ("tenant_id") DO UPDATE SET "min_rest_minutes" = EXCLUDED."min_rest_minutes", "max_weekly_minutes" = EXCLUDED."max_weekly_minutes",
             "night_start" = EXCLUDED."night_start", "night_end" = EXCLUDED."night_end", "updated_by" = EXCLUDED."updated_by", "updated_at" = now()`,
          [actor.tenantId, next.minRestMinutes, next.maxWeeklyMinutes, next.nightStart, next.nightEnd, actor.userId]
        )
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'shift_settings',
        resourceId: actor.tenantId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { ...before },
        afterSummary: { ...next }
      })
    )
    return { ...next, isDefault: false }
  }

  async listHolidays(actor: ShiftActor, year?: number): Promise<Array<{ date: string; name: string }>> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT to_char("holiday_date", 'YYYY-MM-DD') AS date, "name" FROM "shift_holidays"
         WHERE "tenant_id" = $1 AND ($2::int IS NULL OR extract(year FROM "holiday_date") = $2) ORDER BY "holiday_date"`,
        [actor.tenantId, year ?? null]
      )
    )
    return rows.map(r => ({ date: r.date, name: r.name }))
  }

  async addHoliday(dto: CreateShiftHolidayRequestDto, actor: ShiftActor): Promise<{ date: string; name: string }> {
    assertDate(dto.date, 'date')
    await this.auditService.audited(
      async manager => {
        const rows = rowsOf(
          await manager.query(
            `INSERT INTO "shift_holidays" ("tenant_id","holiday_date","name","created_by") VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1`,
            [actor.tenantId, dto.date, dto.name.trim(), actor.userId]
          )
        )
        if (!rows.length) throw new ConflictException('That date is already registered as a holiday')
      },
      () => ({
        action: 'CREATE',
        resourceType: 'shift_holiday',
        resourceId: actor.tenantId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { date: dto.date, name: dto.name }
      })
    )
    return { date: dto.date, name: dto.name.trim() }
  }

  async removeHoliday(date: string, actor: ShiftActor): Promise<void> {
    assertDate(date, 'date')
    await this.auditService.audited(
      async manager => {
        const rows = rowsOf(
          await manager.query(`DELETE FROM "shift_holidays" WHERE "tenant_id" = $1 AND "holiday_date" = $2 RETURNING "name"`, [actor.tenantId, date])
        )
        if (!rows.length) throw new NotFoundException('Holiday not found')
      },
      () => ({
        action: 'DELETE',
        resourceType: 'shift_holiday',
        resourceId: actor.tenantId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { date }
      })
    )
  }
}
