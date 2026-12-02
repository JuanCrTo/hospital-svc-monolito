/** snake_case → camelCase; los numeric de PostgreSQL (texto) se dejan como llegan salvo que la clave esté en `numeric`. */
export function camelize<T = Record<string, unknown>>(row: Record<string, unknown>, numeric: string[] = []): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    const camel = key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())
    out[camel] = numeric.includes(camel) && value !== null && value !== undefined ? Number(value) : value
  }
  return out as T
}

export const camelToSnake = (key: string): string => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`).replace(/(\d+)/, '_$1').replace(/__/g, '_')

/** Fecha de una columna `date`: el driver pg la entrega como Date en hora local; se normaliza a YYYY-MM-DD. */
export function isoDate(value: unknown): string {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }
  return String(value).slice(0, 10)
}

/** `manager.query` de UPDATE/DELETE ... RETURNING devuelve `[filas, afectadas]` en TypeORM 0.3: normaliza a las filas. */
export function rowsOf<T = Record<string, any>>(result: unknown): T[] {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') return result[0] as T[]
  return result as T[]
}
