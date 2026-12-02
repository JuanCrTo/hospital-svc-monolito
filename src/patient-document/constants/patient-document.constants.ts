export const PATIENT_DOCUMENT_CATEGORIES = [
  'identity',
  'insurance_card',
  'external_result',
  'medical_report',
  'referral',
  'consent',
  'disability_certificate',
  'discharge_summary',
  'invoice_support',
  'claim_response',
  'authorization_support',
  'other'
] as const
export type PatientDocumentCategory = (typeof PATIENT_DOCUMENT_CATEGORIES)[number]

/**
 * Soportes del trámite con la aseguradora: cada uno ligado a su recurso, gestionados desde Facturación, Glosas y
 * Autorizaciones con el permiso de ese módulo. No se listan en el expediente general ni en el portal del paciente.
 */
export const BILLING_SUPPORT_CATEGORIES = ['invoice_support', 'claim_response', 'authorization_support'] as const
export type BillingSupportCategory = (typeof BILLING_SUPPORT_CATEGORIES)[number]

export function isBillingSupportCategory(category: string): category is BillingSupportCategory {
  return (BILLING_SUPPORT_CATEGORIES as readonly string[]).includes(category)
}

/** Permisos de módulo para leer / cargar o anular cada tipo de soporte (además de `document:read`). */
export const BILLING_SUPPORT_PERMISSIONS: Record<BillingSupportCategory, { read: string; write: string }> = {
  invoice_support: { read: 'billing:read', write: 'billing:write' },
  claim_response: { read: 'claims:read', write: 'claims:respond' },
  authorization_support: { read: 'authorization:read', write: 'authorization:write' }
}

/** Categorías del expediente general (personal y portal); excluye los soportes de facturación. */
export const GENERAL_DOCUMENT_CATEGORIES = PATIENT_DOCUMENT_CATEGORIES.filter(
  (category): category is Exclude<PatientDocumentCategory, BillingSupportCategory> => !isBillingSupportCategory(category)
)

export const PATIENT_DOCUMENT_SOURCES = ['patient', 'staff'] as const
export type PatientDocumentSource = (typeof PATIENT_DOCUMENT_SOURCES)[number]

/** Tamaño máximo configurable con PATIENT_DOCUMENT_MAX_SIZE_BYTES. */
export const PATIENT_DOCUMENT_MAX_SIZE_ENV = 'PATIENT_DOCUMENT_MAX_SIZE_BYTES'

/** Límite duro de multer (el límite fino se valida en el servicio). */
export const PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES = 25 * 1024 * 1024
