/** Horas mínimas de anticipación para que el paciente cancele o reprograme desde el portal. */
export const MIN_HOURS_BEFORE_CHANGE = 2

/** Citas futuras activas que un paciente puede tener agendadas desde el portal. */
export const MAX_ACTIVE_PORTAL_APPOINTMENTS = 5

export const APPOINTMENT_SCOPES = ['upcoming', 'past', 'all'] as const
export type AppointmentScope = (typeof APPOINTMENT_SCOPES)[number]

/** Solo se publican al paciente resultados validados; los preliminares quedan para el personal. */
export const PATIENT_VISIBLE_RESULT_STATUSES = ['final', 'corrected'] as const
