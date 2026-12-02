/** Tipos de pagador (entidad responsable de pago) en el sistema de salud colombiano. */
export const PAYER_TYPES = [
  'eps_contributivo',
  'eps_subsidiado',
  'medicina_prepagada',
  'poliza_salud',
  'soat',
  'arl',
  'regimen_especial',
  'entidad_territorial',
  'particular',
  'otro'
] as const
export type PayerType = (typeof PAYER_TYPES)[number]

export const PAYER_STATUSES = ['active', 'inactive'] as const
export type PayerStatus = (typeof PAYER_STATUSES)[number]

/** Régimen de afiliación que atiende el pagador. */
export const PAYER_REGIMES = ['contributivo', 'subsidiado', 'especial', 'excepcion', 'no_aplica'] as const
export type PayerRegime = (typeof PAYER_REGIMES)[number]

export const PAYER_DEFAULT_PAYMENT_TERM_DAYS = 30
