/** Dinero en centavos enteros (nunca float). Las tasas llegan como texto de numeric(7,4) y se aplican con BigInt. */
export const toCents = (value: string | number): number => Math.round(Number(value) * 100)
export const fromCents = (cents: number): string => (cents / 100).toFixed(2)

/** Escala una tasa (máx. 4 decimales) a enteros x10000; el redondeo elimina el ruido de coma flotante. */
export function rateToScaled(rate: string | number): bigint {
  return BigInt(Math.round(Number(rate) * 10000))
}

/** cents × (rate %) con redondeo half-up al centavo. */
export function applyRate(cents: number, rate: string | number): number {
  return divRound(BigInt(cents) * rateToScaled(rate), 1_000_000n)
}

/** cents × numerador / denominador con redondeo half-up. */
export function proportion(cents: number, numerator: number, denominator: number): number {
  // numerador en centésimas (p. ej. días con 2 decimales)
  return divRound(BigInt(cents) * BigInt(Math.round(numerator * 100)), BigInt(Math.round(denominator * 100)))
}

function divRound(numerator: bigint, denominator: bigint): number {
  const negative = numerator < 0n
  const n = negative ? -numerator : numerator
  const q = (n * 2n + denominator) / (denominator * 2n)
  return Number(negative ? -q : q)
}
