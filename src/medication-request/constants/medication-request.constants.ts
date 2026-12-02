export const MEDICATION_REQUEST_TYPES = ['renewal', 'delivery'] as const
export type MedicationRequestType = (typeof MEDICATION_REQUEST_TYPES)[number]

export const MEDICATION_REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'dispensed', 'cancelled'] as const
export type MedicationRequestStatus = (typeof MEDICATION_REQUEST_STATUSES)[number]

/**
 * Las ventanas de elegibilidad (días desde que se emitió la fórmula) son parámetros del hospital:
 * `medication_request.delivery_window_days` (entrega; fórmula activa, defecto 30) y
 * `medication_request.renewal_window_days` (renovación; fórmula no anulada, defecto 90). Ver
 * `hospital-parameters/constants/known-parameters.constants.ts`.
 */

/** Decisiones posibles del personal según el tipo de solicitud. */
export const RENEWAL_DECISIONS = ['approved', 'rejected'] as const
export const DELIVERY_DECISIONS = ['approved', 'rejected', 'dispensed'] as const

export const MEDICATION_REQUEST_REASON_MIN = 5
export const MEDICATION_REQUEST_TEXT_MAX = 500
