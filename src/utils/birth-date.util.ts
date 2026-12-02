import { HOSPITAL_TIME_ZONE, MAX_AGE_YEARS } from 'src/patient/patient.constants'

export type BirthDateCheck = 'valid' | 'invalid_format' | 'impossible_date' | 'future' | 'too_old'

export function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  const isReal = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return isReal ? { year, month, day } : null
}

/** Día calendario de `now` en la zona indicada (no en UTC). */
export function localDay(now: Date, timeZone: string): { year: number; month: number; day: number } {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now)
    .split('-')
    .map(Number)
  return { year, month, day }
}

export function calculateAge(birth: string, now: Date, timeZone: string = HOSPITAL_TIME_ZONE): number {
  const b = parseIsoDate(birth)
  if (!b) return 0
  const today = localDay(now, timeZone)
  let age = today.year - b.year
  const monthDiff = today.month - b.month
  if (monthDiff < 0 || (monthDiff === 0 && today.day < b.day)) age--
  return Math.max(age, 0)
}

export function checkBirthDate(value: unknown, now: Date, timeZone: string = HOSPITAL_TIME_ZONE): BirthDateCheck {
  if (typeof value !== 'string') return 'invalid_format'
  const dayPart = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayPart)) return 'invalid_format'
  const birth = parseIsoDate(dayPart)
  if (!birth) return 'impossible_date'
  const today = localDay(now, timeZone)
  if (toKey(birth) > toKey(today)) return 'future'
  if (toKey(birth) < toKey({ ...today, year: today.year - MAX_AGE_YEARS })) return 'too_old'
  return 'valid'
}

const toKey = ({ year, month, day }: { year: number; month: number; day: number }) => year * 10000 + month * 100 + day
