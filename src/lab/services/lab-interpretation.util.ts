import { LabRangeSex } from '../constants/lab.constants'
import { LabInterpretation } from '../interfaces/lab.interface'
import { LabReferenceRange } from '../model/lab-reference-range.entity'

/** Edad en años cumplidos a una fecha. */
export function ageInYears(birthDate: string | null | undefined, at: Date): number | null {
  if (!birthDate) return null
  const birth = new Date(`${birthDate}T00:00:00Z`)
  if (Number.isNaN(birth.getTime())) return null
  let age = at.getUTCFullYear() - birth.getUTCFullYear()
  const monthDiff = at.getUTCMonth() - birth.getUTCMonth()
  if (monthDiff < 0 || (monthDiff === 0 && at.getUTCDate() < birth.getUTCDate())) age--
  return age
}

/** Selecciona el rango más específico que aplica (sexo y edad). */
export function selectRange(ranges: LabReferenceRange[], sex: LabRangeSex | null, age: number | null): LabReferenceRange | null {
  const candidates = ranges.filter(range => {
    if (range.sex && range.sex !== sex) return false
    if (range.ageMinYears !== null && (age === null || age < range.ageMinYears)) return false
    if (range.ageMaxYears !== null && (age === null || age > range.ageMaxYears)) return false
    return true
  })
  const score = (r: LabReferenceRange) => (r.sex ? 2 : 0) + (r.ageMinYears !== null || r.ageMaxYears !== null ? 1 : 0)
  return candidates.sort((a, b) => score(b) - score(a))[0] ?? null
}

/** Interpreta el valor numérico contra el rango; valores no numéricos quedan 'unknown'. */
export function interpretValue(value: string, range: LabReferenceRange | null): LabInterpretation {
  if (!range) return 'unknown'
  const numeric = Number(value.trim().replace(',', '.'))
  if (!Number.isFinite(numeric)) return 'unknown'
  if ((range.criticalLow !== null && numeric <= range.criticalLow) || (range.criticalHigh !== null && numeric >= range.criticalHigh)) {
    return 'critical'
  }
  if (range.minValue === null && range.maxValue === null) return 'unknown'
  if ((range.minValue !== null && numeric < range.minValue) || (range.maxValue !== null && numeric > range.maxValue)) return 'abnormal'
  return 'normal'
}

/** Texto del rango para lab_results.reference_range. */
export function formatRange(range: LabReferenceRange | null): string | undefined {
  if (!range || (range.minValue === null && range.maxValue === null)) return undefined
  if (range.minValue === null) return `<= ${range.maxValue}`
  if (range.maxValue === null) return `>= ${range.minValue}`
  return `${range.minValue} - ${range.maxValue}`
}
