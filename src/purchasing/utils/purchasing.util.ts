import { ForbiddenException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PURCHASE_NUMBER_PADDING } from '../constants/purchasing.constants'
import { PurchasingActor } from '../interfaces/purchasing.interface'

export type Row = Record<string, unknown>

export function toPurchasingActor(ctx: AuthContext): PurchasingActor {
  if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
  if (!ctx.facilityId) throw new ForbiddenException('Se requiere una sede activa')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
}

const NEXT_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value") VALUES ($1, $2, 'ALL', 1)
  ON CONFLICT ("tenant_id", "scope", "period") DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

/** Consecutivo por hospital (UPSERT atómico dentro de la transacción del documento). */
export async function nextNumber(manager: EntityManager, tenantId: string, [scope, prefix]: readonly [string, string]): Promise<string> {
  const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_NUMBER_SQL, [tenantId, scope])
  return `${prefix}-${String(Number(rows[0].last_value)).padStart(PURCHASE_NUMBER_PADDING, '0')}`
}

const camel = (key: string): string => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

/** snake_case → camelCase; las columnas numeric (texto en pg) listadas se convierten a número. */
export function camelize<T = Row>(row: Row, numeric: string[] = []): T {
  const out: Row = {}
  for (const [key, value] of Object.entries(row)) {
    const name = camel(key)
    out[name] =
      numeric.includes(name) && value !== null && value !== undefined
        ? Number(value)
        : value instanceof Date && /(_on|_date)$/.test(key)
          ? value.toISOString().slice(0, 10)
          : value
  }
  return out as T
}

/** Evita que Excel interprete una celda como fórmula y escapa comillas/separadores. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** `manager.query` de UPDATE/DELETE ... RETURNING devuelve `[filas, afectadas]` en este driver: normaliza a las filas. */
export function returned(result: unknown): Row[] {
  return Array.isArray(result) && Array.isArray(result[0]) ? (result[0] as Row[]) : (result as Row[])
}
