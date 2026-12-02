import { BadRequestException } from '@nestjs/common'
import { AGING_BUCKETS, AgingBucketKey, AgreementFrequency } from '../constants/receivable.constants'
import { InstallmentPlanItem } from '../interfaces/receivable.interface'

export const toCents = (value: number | string | null | undefined): number => Math.round(Number(value ?? 0) * 100)

export const fromCents = (cents: number): number => Math.round(cents) / 100

/** Rango de edad según días vencidos. */
export function bucketFor(daysOverdue: number): AgingBucketKey {
  const bucket = AGING_BUCKETS.find(b => (b.min === null || daysOverdue >= b.min) && (b.max === null || daysOverdue <= b.max))
  return bucket.key
}

/** Suma días/semanas/meses a una fecha ISO (YYYY-MM-DD) en UTC. */
export function addPeriod(isoDate: string, frequency: AgreementFrequency, steps: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (frequency === 'weekly') date.setUTCDate(date.getUTCDate() + 7 * steps)
  else if (frequency === 'biweekly') date.setUTCDate(date.getUTCDate() + 14 * steps)
  else {
    const day = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() + steps)
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    date.setUTCDate(Math.min(day, lastDay))
  }
  return date.toISOString().slice(0, 10)
}

/** Cuotas iguales en centavos; la última absorbe la diferencia de redondeo. */
export function buildEqualInstallments(
  totalCents: number,
  count: number,
  firstDueDate: string,
  frequency: AgreementFrequency
): InstallmentPlanItem[] {
  if (count < 1) throw new BadRequestException('Installments must be at least 1')
  const base = Math.floor(totalCents / count)
  if (base <= 0) throw new BadRequestException('Agreement amount is too small for the number of installments')
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    dueDate: addPeriod(firstDueDate, frequency, index),
    amountCents: index === count - 1 ? totalCents - base * (count - 1) : base
  }))
}

/** Días entre dos fechas ISO (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

export const todayIso = (): string => new Date().toISOString().slice(0, 10)

/** Escapa un valor para CSV. */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
