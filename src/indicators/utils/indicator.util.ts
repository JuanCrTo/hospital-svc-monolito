import { ConflictException, ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { Direction, IndicatorActor, TrafficLight } from '../interfaces/indicator.interface'

export function toIndicatorActor(ctx: AuthContext): IndicatorActor {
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

export function isoDate(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }
  return String(value).slice(0, 10)
}

/** TypeORM devuelve [filas, cantidad] en las sentencias de modificación con RETURNING; normaliza a la lista de filas. */
export function rowsOf(result: unknown): Array<Record<string, unknown>> {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as Array<Record<string, unknown>>
}

export function dbCode(error: unknown): string | undefined {
  const driver = (error as { driverError?: { code?: string } }).driverError ?? (error as { code?: string })
  return driver?.code
}

export function rethrowDb(error: unknown): never {
  const code = dbCode(error)
  if (code === '23505') throw new ConflictException('Ya existe un registro que entra en conflicto; recargue e intente de nuevo')
  if (code === '23514') throw new ConflictException('La operación incumple una regla de integridad de indicadores')
  if (code === '23503') throw new ConflictException('Un dato referenciado no existe o no es válido')
  throw error
}

/**
 * Semáforo: misma regla que la función SQL `indicator_status`.
 * Mayor es mejor: >= verde → verde; >= amarillo → amarillo; si no, rojo. Menor es mejor: al revés.
 */
export function trafficLight(direction: Direction, value: number | null, green: number | null, yellow: number | null): TrafficLight {
  if (value === null || value === undefined || Number.isNaN(value)) return 'no_data'
  if (green === null || green === undefined || yellow === null || yellow === undefined) return 'no_target'
  if (direction === 'higher') return value >= green ? 'green' : value >= yellow ? 'yellow' : 'red'
  return value <= green ? 'green' : value <= yellow ? 'yellow' : 'red'
}

export type TrendDirection = 'improving' | 'worsening' | 'stable' | 'insufficient_data'

export interface TrendResult {
  points: number
  first: number | null
  last: number | null
  delta: number | null
  /** Pendiente por periodo de la regresión lineal sobre los puntos con valor. */
  slope: number | null
  trend: TrendDirection
}

/** Tendencia de una serie ordenada de más antigua a más reciente; los puntos sin valor se ignoran. */
export function computeTrend(values: Array<number | null>, direction: Direction): TrendResult {
  const pts = values.filter((v): v is number => v !== null && !Number.isNaN(v))
  if (pts.length < 2) {
    return { points: pts.length, first: pts[0] ?? null, last: pts[pts.length - 1] ?? null, delta: null, slope: null, trend: 'insufficient_data' }
  }
  const n = pts.length
  const meanX = (n - 1) / 2
  const meanY = pts.reduce((a, b) => a + b, 0) / n
  let num = 0
  let den = 0
  pts.forEach((y, x) => {
    num += (x - meanX) * (y - meanY)
    den += (x - meanX) ** 2
  })
  const slope = Math.round((num / den) * 10000) / 10000
  const delta = Math.round((pts[n - 1] - pts[0]) * 10000) / 10000
  let trend: TrendDirection = 'stable'
  if (slope !== 0) trend = slope > 0 === (direction === 'higher') ? 'improving' : 'worsening'
  return { points: n, first: pts[0], last: pts[n - 1], delta, slope, trend }
}

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

export function validDate(value: string): boolean {
  const t = Date.parse(`${value}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value
}

export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
