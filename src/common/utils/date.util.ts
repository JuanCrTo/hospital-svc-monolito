import { BadRequestException } from '@nestjs/common'

/** Parsea una fecha ISO y lanza 400 si es inválida. */
export function parseIsoDate(value: string, field: string): Date {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${field} must be a valid ISO date`)
  return date
}

/** Suma días hábiles (lunes a viernes) a una fecha. No contempla festivos. */
export function addBusinessDays(from: Date, days: number): Date {
  const result = new Date(from)
  let added = 0
  while (added < days) {
    result.setUTCDate(result.getUTCDate() + 1)
    const weekday = result.getUTCDay()
    if (weekday !== 0 && weekday !== 6) added++
  }
  return result
}

/** Devuelve YYYY-MM-DD en UTC. */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}
