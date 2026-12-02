/** `credited`: totalmente acreditada con notas crédito (sin pagos). `void`: solo borradores anulados. */
export const INVOICE_STATUSES = ['draft', 'issued', 'partially_paid', 'paid', 'credited', 'void'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

/** Estados en los que la factura admite pagos. */
export const PAYABLE_INVOICE_STATUSES: InvoiceStatus[] = ['issued', 'partially_paid']

export const PAYMENT_METHODS = ['cash', 'card', 'transfer', 'pse', 'insurance'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** Métodos que el paciente puede usar desde el portal. */
export const PORTAL_PAYMENT_METHODS = ['card', 'pse'] as const
export type PortalPaymentMethod = (typeof PORTAL_PAYMENT_METHODS)[number]

export const PAYMENT_STATUSES = ['pending', 'approved', 'rejected', 'refunded'] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export const PAYMENT_CHANNELS = ['front_desk', 'portal'] as const
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number]

export const DEFAULT_CURRENCY = 'COP'
export const INVOICE_NUMBER_PREFIX = 'FAC'
export const PAYMENT_RECEIPT_PREFIX = 'REC'
export const CREDIT_NOTE_PREFIX = 'NC'
/** Motivo mínimo de una nota crédito. */
export const CREDIT_NOTE_REASON_MIN_LENGTH = 10
export const DEFAULT_INVOICE_DUE_DAYS = 30
export const MAX_INVOICE_LINES = 100
