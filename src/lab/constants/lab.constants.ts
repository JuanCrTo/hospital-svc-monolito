export const LAB_SECTIONS = ['hematologia', 'quimica', 'microbiologia', 'inmunologia', 'uroanalisis', 'coprologia', 'hormonas', 'otros'] as const
export type LabSection = (typeof LAB_SECTIONS)[number]

export const LAB_SPECIMEN_TYPES = ['sangre_total', 'suero', 'plasma', 'orina', 'heces', 'hisopado', 'lcr', 'otro'] as const
export type LabSpecimenType = (typeof LAB_SPECIMEN_TYPES)[number]

export const LAB_RANGE_SEXES = ['F', 'M'] as const
export type LabRangeSex = (typeof LAB_RANGE_SEXES)[number]

export const LAB_SPECIMEN_STATUSES = ['pendiente_toma', 'tomada', 'recibida', 'en_proceso', 'procesada', 'rechazada'] as const
export type LabSpecimenStatus = (typeof LAB_SPECIMEN_STATUSES)[number]

/** Máquina de estados de la muestra. */
export const LAB_SPECIMEN_TRANSITIONS: Record<LabSpecimenStatus, LabSpecimenStatus[]> = {
  pendiente_toma: ['tomada', 'rechazada'],
  tomada: ['recibida', 'rechazada'],
  recibida: ['en_proceso', 'rechazada'],
  en_proceso: ['procesada', 'rechazada'],
  procesada: [],
  rechazada: []
}

export const LAB_REJECTION_REASONS = ['hemolizada', 'insuficiente', 'mal_rotulada', 'coagulada', 'fuera_de_tiempo', 'otro'] as const
export type LabRejectionReason = (typeof LAB_REJECTION_REASONS)[number]

/** Estados que permiten capturar resultados. */
export const LAB_CAPTURE_STATUSES: LabSpecimenStatus[] = ['recibida', 'en_proceso']
export const LAB_WORKLIST_STATUSES: LabSpecimenStatus[] = ['recibida', 'en_proceso']

export const LAB_RESULT_STAGES = ['preliminary', 'final'] as const
export type LabResultStage = (typeof LAB_RESULT_STAGES)[number]

/** Peso de prioridad de la orden para la lista de trabajo. */
export const LAB_PRIORITY_WEIGHT: Record<string, number> = { stat: 0, urgent: 1, routine: 2 }

export const LAB_SPECIMEN_SEQUENCE_SCOPE = 'lab_specimen'
export const LAB_ACCESSION_PREFIX = 'LAB'
export const LAB_ACCESSION_PADDING = 7
export const LAB_VALIDATION_REASON = 'Validación por bacteriólogo'
