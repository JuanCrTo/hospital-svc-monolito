/** Permiso que exime de la relación de atención (dirección médica, auditoría). */
export const PATIENT_ACCESS_ALL_PERMISSION = 'patient:access_all'

/** Permiso para gestionar agendas de OTROS profesionales. */
export const APPOINTMENT_MANAGE_PERMISSION = 'appointment:manage'

/** Cabecera para acceso de emergencia (break-the-glass) sin relación de atención. */
export const ACCESS_REASON_HEADER = 'x-access-reason'
export const ACCESS_REASON_MIN_LENGTH = 15

/** Ventana de la relación directa profesional-paciente. */
export const DIRECT_RELATIONSHIP_DAYS = 365
/** Ventana de la relación por actividad en la sede (farmacia, laboratorio, equipo de turno). */
export const FACILITY_ACTIVITY_DAYS = 30

export const CARE_RELATIONSHIP_PARAM_KEY = 'careRelationshipParam'

/** Clave en el request donde el guard deja el paciente/recurso resuelto para auditar la lectura. */
export const CARE_ACCESS_REQUEST_KEY = 'careAccess'

export interface CareAccessRequestInfo {
  patientId: string
  resource: string
  resourceId: string
  breakGlass: boolean
}

/** Metadata de @AuditPatientRead: rutas de pacientes que no exigen relación de atención pero sí dejan rastro. */
export const AUDIT_PATIENT_READ_KEY = 'auditPatientRead'

export interface AuditPatientReadTarget {
  mode: 'byId' | 'search'
  param?: string
}
