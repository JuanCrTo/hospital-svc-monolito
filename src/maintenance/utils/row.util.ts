import { ConflictException, ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { MaintenanceActor } from '../interfaces/maintenance.interface'

export function toMaintenanceActor(ctx: AuthContext): MaintenanceActor {
  if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
  if (!ctx.facilityId) throw new ForbiddenException('Se requiere una sede activa')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
}

export function camelize<T = Record<string, unknown>>(row: Record<string, unknown>, numeric: string[] = []): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    const camel = key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())
    out[camel] = numeric.includes(camel) && value !== null && value !== undefined ? Number(value) : value
  }
  return out as T
}

export const ORDER_NUMERIC = ['laborCost', 'externalCost', 'partsCost', 'totalCost', 'approvedTotal', 'downtimeMinutes']

export function isoDate(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date)
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  return String(value).slice(0, 10)
}

/** Evita la inyección de fórmulas en CSV y escapa comillas y separadores. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Traduce errores de la BD que la app no anticipó a 409 en español (sin exponer detalles internos). */
export function dbCode(error: unknown): string | undefined {
  const driver = (error as { driverError?: { code?: string } }).driverError ?? (error as { code?: string })
  return driver?.code
}

export function rethrowDb(error: unknown): never {
  const code = dbCode(error)
  if (code === '23505') throw new ConflictException('Ya existe un registro que entra en conflicto; recargue e intente de nuevo')
  if (code === '23514') throw new ConflictException('La operación incumple una regla de integridad de mantenimiento')
  if (code === '23503') throw new ConflictException('Un dato referenciado no existe o no es válido')
  throw error
}

/** TypeORM devuelve [filas, cantidad] en las sentencias de modificación con RETURNING; esto normaliza a la lista de filas. */
export function rowsOf(result: unknown): Array<Record<string, unknown>> {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as Array<Record<string, unknown>>
}
