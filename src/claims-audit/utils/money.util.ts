/** Conversión a centavos para evitar errores de punto flotante. */
export function toCents(value: number | string | null | undefined): number {
  return Math.round(Number(value ?? 0) * 100)
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100
}
