/**
 * Utilidades de fecha en hora de Bogotá (UTC-5, sin horario de verano), la zona por defecto de las sedes.
 * Las fechas son relativas al día de ejecución para que agendas, vencimientos y alertas luzcan vigentes.
 */
const OFFSET = '-05:00'
const DAY_MS = 86_400_000

const todayBogota = (): string => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10)

export const TODAY = todayBogota()
export const CURRENT_YEAR = String(new Date().getUTCFullYear())

/** Fecha 'YYYY-MM-DD' desplazada `days` días desde hoy. */
export function day(days: number, from: string = TODAY): string {
  const base = new Date(`${from}T12:00:00Z`)
  return new Date(base.getTime() + days * DAY_MS).toISOString().slice(0, 10)
}

/** Instante en hora local de Bogotá: `at(-3, '08:15')` → hace tres días a las 8:15 a. m. */
export function at(days: number, time: string, from: string = TODAY): Date {
  return new Date(`${day(days, from)}T${time.length === 5 ? `${time}:00` : time}${OFFSET}`)
}

/** Instante a partir de una fecha concreta. */
export function on(date: string, time: string): Date {
  return new Date(`${date}T${time.length === 5 ? `${time}:00` : time}${OFFSET}`)
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000)
}

/** Día de la semana como EXTRACT(DOW): 0 = domingo … 6 = sábado. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

/**
 * N-ésimo día (0 = el más cercano) que cae en alguno de `weekdays`, buscando hacia atrás
 * (`direction = -1`, incluye hoy) o hacia adelante (`direction = 1`, desde mañana).
 */
export function scheduleDate(weekdays: number[], direction: 1 | -1, nth = 0, startOffset?: number): string {
  let offset = startOffset ?? (direction === 1 ? 1 : 0)
  let found = -1
  for (let guard = 0; guard < 400; guard++, offset += direction) {
    const candidate = day(offset)
    if (weekdays.includes(weekdayOf(candidate)) && ++found === nth) return candidate
  }
  throw new Error('No schedule date found')
}

/** Suma días hábiles (lunes a viernes), como los plazos de PQRS y glosas. */
export function addBusinessDays(date: string, businessDays: number): string {
  let current = date
  let remaining = businessDays
  while (remaining > 0) {
    current = day(1, current)
    const weekday = weekdayOf(current)
    if (weekday !== 0 && weekday !== 6) remaining--
  }
  return current
}

export function minutesBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 60_000)
}
