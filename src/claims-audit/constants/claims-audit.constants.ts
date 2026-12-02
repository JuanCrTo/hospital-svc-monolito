/**
 * Auditoría de cuentas médicas: radicación ante pagadores y gestión de glosas.
 * Referencias: Resolución 3047 de 2008 (Anexo técnico 6, Manual Único de Glosas, devoluciones y respuestas)
 * y Ley 1438 de 2011 art. 57 (plazos de glosa y respuesta).
 */

// ── Radicaciones (cuentas de cobro) ──────────────────────────────────────
export const CLAIM_FILING_STATUSES = ['preparada', 'radicada', 'en_auditoria', 'glosada', 'aprobada', 'cerrada', 'devuelta'] as const
export type ClaimFilingStatus = (typeof CLAIM_FILING_STATUSES)[number]

export const CLAIM_FILING_TRANSITIONS: Record<ClaimFilingStatus, ClaimFilingStatus[]> = {
  preparada: ['radicada'],
  radicada: ['en_auditoria', 'glosada', 'aprobada', 'devuelta'],
  en_auditoria: ['glosada', 'aprobada', 'devuelta'],
  glosada: ['cerrada'],
  aprobada: ['cerrada'],
  cerrada: [],
  devuelta: []
}

/** Estados en los que el pagador puede registrar glosas. */
export const GLOSABLE_FILING_STATUSES: ClaimFilingStatus[] = ['radicada', 'en_auditoria', 'glosada']

/** Estados de factura (billing) que se consideran emitidas y radicables. */
export const FILEABLE_INVOICE_STATUSES = ['issued', 'partially_paid', 'paid']

export const CLAIM_FILING_SEQUENCE_SCOPE = 'claim_filing'
export const CLAIM_FILING_NUMBER_PREFIX = 'RAD'
export const CLAIM_FILING_NUMBER_PADDING = 6

// ── Plazos (días hábiles, Ley 1438 de 2011 art. 57) ──────────────────────
/** Días hábiles del pagador para formular glosas desde la radicación. */
export const PAYER_GLOSA_DEADLINE_BUSINESS_DAYS = 20
/** Días hábiles del prestador para responder la glosa desde su notificación. */
export const PROVIDER_RESPONSE_DEADLINE_BUSINESS_DAYS = 15
/** Días hábiles del pagador para decidir sobre la respuesta (levantar o ratificar). */
export const PAYER_DECISION_DEADLINE_BUSINESS_DAYS = 10

// ── Glosas ───────────────────────────────────────────────────────────────
export const GLOSA_STATUSES = [
  'abierta',
  'respondida',
  'aceptada_total',
  'aceptada_parcial',
  'levantada',
  'ratificada',
  'conciliada',
  'cerrada'
] as const
export type GlosaStatus = (typeof GLOSA_STATUSES)[number]

export const GLOSA_TRANSITIONS: Record<GlosaStatus, GlosaStatus[]> = {
  abierta: ['respondida'],
  respondida: ['aceptada_total', 'aceptada_parcial', 'levantada', 'ratificada'],
  aceptada_total: ['cerrada'],
  levantada: ['cerrada'],
  aceptada_parcial: ['conciliada', 'cerrada'],
  ratificada: ['conciliada', 'cerrada'],
  conciliada: ['cerrada'],
  cerrada: []
}

/** Decisiones del pagador sobre la respuesta del prestador. */
export const GLOSA_DECISIONS = ['aceptada_total', 'aceptada_parcial', 'levantada', 'ratificada'] as const
export type GlosaDecision = (typeof GLOSA_DECISIONS)[number]

/** Glosas que aún requieren gestión (bloquean cierre y nueva radicación). */
export const PENDING_GLOSA_STATUSES: GlosaStatus[] = ['abierta', 'respondida', 'aceptada_parcial', 'ratificada']
/** Glosas que no cuentan en el tope por factura (la glosa fue retirada). */
export const NON_COUNTING_GLOSA_STATUSES: GlosaStatus[] = ['levantada']

/** Conceptos generales del Manual Único de Glosas (primer dígito del código). */
export const GLOSA_CONCEPTS = {
  1: 'Facturación',
  2: 'Tarifas',
  3: 'Soportes',
  4: 'Autorización',
  5: 'Cobertura',
  6: 'Pertinencia',
  8: 'Devoluciones',
  9: 'Respuestas a glosas'
} as const
export type GlosaConceptCode = keyof typeof GLOSA_CONCEPTS
export const GLOSA_CONCEPT_CODES = Object.keys(GLOSA_CONCEPTS).map(Number) as GlosaConceptCode[]
/** Los conceptos 8 y 9 no los usa el pagador para glosar (devoluciones y respuestas). */
export const PAYER_GLOSA_CONCEPT_CODES: GlosaConceptCode[] = [1, 2, 3, 4, 5, 6]

/** Código específico de 3 dígitos; el primero es el concepto general. */
export const GLOSA_SPECIFIC_CODE_REGEX = /^[1-9]\d{2}$/

/**
 * Códigos de respuesta del prestador (versión simplificada del concepto 9 del Manual):
 * 996 glosa no aceptada / subsanada (acepta 0), 997 aceptada parcialmente, 998 aceptada totalmente.
 */
export const GLOSA_RESPONSE_CODES = {
  '996': 'Glosa no aceptada / subsanada',
  '997': 'Glosa aceptada parcialmente',
  '998': 'Glosa aceptada totalmente'
} as const
export type GlosaResponseCode = keyof typeof GLOSA_RESPONSE_CODES
export const GLOSA_RESPONSE_CODE_LIST = Object.keys(GLOSA_RESPONSE_CODES) as GlosaResponseCode[]

export const GLOSA_EVENT_TYPES = ['created', 'responded', 'resolved', 'conciliated', 'closed'] as const
export type GlosaEventType = (typeof GLOSA_EVENT_TYPES)[number]

export const PRECHECK_SEVERITIES = ['error', 'warning'] as const
export type PrecheckSeverity = (typeof PRECHECK_SEVERITIES)[number]

export const CLAIMS_DEFAULT_PAGE_SIZE = 20
export const CLAIMS_MAX_PAGE_SIZE = 100
