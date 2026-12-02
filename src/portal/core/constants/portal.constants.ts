/** Permiso que habilita los endpoints de autoservicio del paciente (`/portal/**`). */
export const PORTAL_PERMISSION = 'portal:access'

/** Rol por tenant que se asigna automáticamente a los pacientes que usan el portal. */
export const PATIENT_PORTAL_ROLE = {
  code: 'patient_portal',
  name: 'Paciente (portal)',
  description: 'Acceso de autoservicio del paciente al portal'
} as const

export const PORTAL_API_TAG = 'Portal del paciente'
