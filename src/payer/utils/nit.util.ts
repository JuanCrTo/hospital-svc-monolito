// Pesos DIAN aplicados desde el dígito menos significativo
const DIAN_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]

export const NIT_PATTERN = /^\d{6,15}$/

/** Calcula el dígito de verificación DIAN de un NIT (solo dígitos). */
export function computeNitVerificationDigit(nit: string): string {
  const digits = nit.split('').reverse()
  const sum = digits.reduce((acc, digit, index) => acc + Number(digit) * DIAN_WEIGHTS[index], 0)
  const remainder = sum % 11
  return String(remainder > 1 ? 11 - remainder : remainder)
}

/** Limpia puntos, espacios y guiones; separa el DV si viene como "900123456-7". */
export function parseNit(raw: string): { nit: string; verificationDigit: string | null } {
  const cleaned = raw.replace(/[.\s]/g, '')
  const [nit, dv] = cleaned.split('-')
  return { nit, verificationDigit: dv ?? null }
}

export function isValidNitVerificationDigit(nit: string, verificationDigit: string): boolean {
  return computeNitVerificationDigit(nit) === verificationDigit
}

/** Normaliza texto para comparar nombres (sin acentos, mayúsculas, espacios simples). */
export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}
