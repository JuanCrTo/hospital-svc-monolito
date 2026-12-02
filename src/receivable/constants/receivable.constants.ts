/** Tipos de deudor: pagador (EPS, aseguradora…) o paciente particular. */
export const DEBTOR_TYPES = ['payer', 'patient'] as const
export type DebtorType = (typeof DEBTOR_TYPES)[number]

/** Clave del grupo de cartera de particulares en el aging. */
export const PRIVATE_DEBTOR_KEY = 'particulares'

/** Estados de factura que pueden tener cartera (las anuladas y borradores quedan fuera). */
export const RECEIVABLE_INVOICE_STATUSES = ['issued', 'partially_paid', 'paid'] as const

/** Rangos de edad por días vencidos (max null = sin límite). */
export const AGING_BUCKETS = [
  { key: 'current', label: 'Corriente (no vencida)', min: null, max: 0 },
  { key: 'd1_30', label: '1-30 días', min: 1, max: 30 },
  { key: 'd31_60', label: '31-60 días', min: 31, max: 60 },
  { key: 'd61_90', label: '61-90 días', min: 61, max: 90 },
  { key: 'd91_180', label: '91-180 días', min: 91, max: 180 },
  { key: 'd181_360', label: '181-360 días', min: 181, max: 360 },
  { key: 'over_360', label: 'Más de 360 días', min: 361, max: null }
] as const
export type AgingBucketKey = (typeof AGING_BUCKETS)[number]['key']
export const AGING_BUCKET_KEYS = AGING_BUCKETS.map(b => b.key) as AgingBucketKey[]

/** Porcentaje sugerido de deterioro por rango de edad. */
export const PROVISION_RATES: Record<AgingBucketKey, number> = {
  current: 0,
  d1_30: 0,
  d31_60: 5,
  d61_90: 10,
  d91_180: 33,
  d181_360: 50,
  over_360: 100
}

/** Días del periodo para el DSO aproximado. */
export const DSO_PERIOD_DAYS = 90

export const COLLECTION_ACTION_TYPES = ['call', 'email', 'letter', 'persuasive_collection', 'visit', 'legal_collection', 'other'] as const
export type CollectionActionType = (typeof COLLECTION_ACTION_TYPES)[number]

export const COLLECTION_ACTION_RESULTS = [
  'contacted',
  'no_answer',
  'payment_promise',
  'agreement_proposed',
  'dispute',
  'wrong_contact',
  'refused',
  'other'
] as const
export type CollectionActionResult = (typeof COLLECTION_ACTION_RESULTS)[number]

export const AGREEMENT_STATUSES = ['active', 'fulfilled', 'defaulted', 'cancelled'] as const
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number]

export const INSTALLMENT_STATUSES = ['pending', 'paid'] as const
export type InstallmentStatus = (typeof INSTALLMENT_STATUSES)[number]

export const AGREEMENT_FREQUENCIES = ['weekly', 'biweekly', 'monthly'] as const
export type AgreementFrequency = (typeof AGREEMENT_FREQUENCIES)[number]

/** Días de gracia tras el vencimiento de una cuota antes de declarar incumplido el acuerdo. */
export const AGREEMENT_DEFAULT_GRACE_DAYS = 30

export const AGREEMENT_MAX_INSTALLMENTS = 60

export const AGREEMENT_SEQUENCE_SCOPE = 'payment_agreement'
export const AGREEMENT_NUMBER_PREFIX = 'AP'
export const AGREEMENT_NUMBER_PADDING = 6
