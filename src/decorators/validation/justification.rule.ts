export const ALLERGY_OVERRIDE_MIN_LENGTH = 20

export function isJustificationValid(reason: unknown, minLength: number = ALLERGY_OVERRIDE_MIN_LENGTH): boolean {
  return typeof reason === 'string' && reason.trim().length >= minLength
}
