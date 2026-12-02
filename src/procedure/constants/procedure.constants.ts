export const PROCEDURE_TYPES = ['menor', 'diagnostico', 'terapeutico', 'quirurgico_ambulatorio'] as const
export type ProcedureType = (typeof PROCEDURE_TYPES)[number]

export const PROCEDURE_PRIORITIES = ['rutinaria', 'prioritaria', 'urgente'] as const
export type ProcedurePriority = (typeof PROCEDURE_PRIORITIES)[number]

export const PROCEDURE_LATERALITIES = ['no_aplica', 'derecha', 'izquierda', 'bilateral'] as const
export type ProcedureLaterality = (typeof PROCEDURE_LATERALITIES)[number]

export const PROCEDURE_ANESTHESIA_TYPES = ['ninguna', 'local', 'sedacion', 'regional', 'general'] as const
export type ProcedureAnesthesiaType = (typeof PROCEDURE_ANESTHESIA_TYPES)[number]

export const PROCEDURE_STATUSES = ['solicitado', 'programado', 'en_curso', 'realizado', 'cancelado', 'suspendido'] as const
export type ProcedureStatus = (typeof PROCEDURE_STATUSES)[number]

/** Transiciones válidas; programado → programado permite reprogramar. */
export const PROCEDURE_TRANSITIONS: Record<ProcedureStatus, ProcedureStatus[]> = {
  solicitado: ['programado', 'cancelado'],
  programado: ['programado', 'en_curso', 'suspendido', 'cancelado'],
  en_curso: ['realizado', 'suspendido'],
  suspendido: ['programado', 'cancelado'],
  realizado: [],
  cancelado: []
}

/** Estados en los que aún se puede registrar el consentimiento. */
export const PROCEDURE_CONSENT_STATUSES: ProcedureStatus[] = ['solicitado', 'programado', 'suspendido']

/** Estados que ocupan la agenda del día. */
export const PROCEDURE_AGENDA_STATUSES: ProcedureStatus[] = ['programado', 'en_curso', 'realizado']

export const PROCEDURE_RESOURCE = 'procedure'
export const PROCEDURE_ADDENDUM_RESOURCE = 'procedure_addendum'
