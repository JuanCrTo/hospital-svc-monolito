export const EMERGENCY_VISIT_STATUSES = ['en_espera_triage', 'en_espera_atencion', 'en_atencion', 'en_observacion', 'egresado', 'cancelado'] as const
export type EmergencyVisitStatus = (typeof EMERGENCY_VISIT_STATUSES)[number]

/** Estados con la visita abierta (cuentan para el tablero y el índice único parcial). */
export const EMERGENCY_OPEN_STATUSES: EmergencyVisitStatus[] = ['en_espera_triage', 'en_espera_atencion', 'en_atencion', 'en_observacion']

/** Transiciones permitidas de la máquina de estados. */
export const EMERGENCY_TRANSITIONS: Record<EmergencyVisitStatus, EmergencyVisitStatus[]> = {
  en_espera_triage: ['en_espera_atencion', 'cancelado'],
  en_espera_atencion: ['en_atencion', 'egresado', 'cancelado'],
  en_atencion: ['en_observacion', 'egresado'],
  en_observacion: ['en_atencion', 'egresado'],
  egresado: [],
  cancelado: []
}

/** Estados en los que se admite (re)triage. */
export const EMERGENCY_TRIAGE_STATUSES: EmergencyVisitStatus[] = ['en_espera_triage', 'en_espera_atencion', 'en_atencion', 'en_observacion']

export const ARRIVAL_MODES = ['propios_medios', 'ambulancia', 'remitido', 'policia', 'otro'] as const
export type ArrivalMode = (typeof ARRIVAL_MODES)[number]

/** "observacion" no egresa: mueve la visita a en_observacion. El resto cierra la visita. */
export const EMERGENCY_DISPOSITIONS = ['alta', 'hospitalizacion', 'remision', 'observacion', 'salida_voluntaria', 'fuga', 'fallecimiento'] as const
export type EmergencyDisposition = (typeof EMERGENCY_DISPOSITIONS)[number]

/** Disposiciones admitidas antes de iniciar la atención médica (el paciente se va sin ser atendido). */
export const PRE_ATTENTION_DISPOSITIONS: EmergencyDisposition[] = ['salida_voluntaria', 'fuga', 'fallecimiento', 'remision']

export const TRIAGE_LEVELS = [1, 2, 3, 4, 5] as const
export type TriageLevel = (typeof TRIAGE_LEVELS)[number]

/**
 * Tiempo objetivo (minutos) entre la clasificación y el inicio de la atención médica.
 * Resolución 5596 de 2015: I atención inmediata; II hasta 30 minutos.
 * III, IV y V no tienen un tiempo fijo en la norma (dependen de la institución y la demanda);
 * se usan valores institucionales habituales: III 120 min, IV 240 min, V 480 min.
 */
export const TRIAGE_TARGET_MINUTES: Record<TriageLevel, number> = { 1: 0, 2: 30, 3: 120, 4: 240, 5: 480 }

export const TRIAGE_LEVEL_LABELS: Record<TriageLevel, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' }

export const EMERGENCY_VISIT_RESOURCE = 'emergency_visit'
