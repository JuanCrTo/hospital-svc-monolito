import { BadRequestException } from '@nestjs/common'
import { EntityManager } from 'typeorm'

/** Normaliza el resultado de `manager.query`: en UPDATE/DELETE con RETURNING, TypeORM devuelve `[filas, cantidad]`. */
export function rowsOf<T = Record<string, any>>(result: unknown): T[] {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') return result[0] as T[]
  return result as T[]
}

/** Valida una fecha `YYYY-MM-DD` real (la BD devolvería 22008 → 500 con fechas imposibles). */
export function assertDate(value: string, field: string): string {
  const parsed = new Date(`${value}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} must be a valid date (YYYY-MM-DD)`)
  }
  return value
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Bloquea a uno o varios empleados en un orden estable (la misma llave que usan los triggers). */
export async function lockEmployees(manager: EntityManager, ids: string[]): Promise<void> {
  for (const id of [...new Set(ids)].sort()) {
    await manager.query(`SELECT shift_lock_employee($1::uuid)`, [id])
  }
}

/** Zona horaria de una sede del hospital (null si no pertenece al hospital). */
export async function facilityTimezone(manager: EntityManager, tenantId: string, facilityId: string): Promise<string | null> {
  const rows = rowsOf<{ timezone: string }>(
    await manager.query('SELECT "timezone" FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2', [facilityId, tenantId])
  )
  return rows[0]?.timezone ?? null
}

export const ASSIGNMENT_COLUMNS = `a."id", a."facility_id", a."department_id", a."employee_id", a."template_id", to_char(a."shift_date", 'YYYY-MM-DD') AS shift_date,
  a."starts_at", a."ends_at", a."status", a."notes", a."confirmed_at", a."cancellation_reason", a."canceled_at", a."created_at"`
