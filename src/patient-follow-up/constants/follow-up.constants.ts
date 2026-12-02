export const FOLLOW_UP_PERMISSION_READ = 'followup:read'
export const FOLLOW_UP_PERMISSION_WRITE = 'followup:write'

/** Categoría del problema que motiva el plan. */
export const FOLLOW_UP_CATEGORIES = [
  'hipertension',
  'diabetes',
  'post_operatorio',
  'gestante',
  'cronico',
  'salud_mental',
  'nutricion',
  'otro'
] as const
export type FollowUpCategory = (typeof FOLLOW_UP_CATEGORIES)[number]

export const FOLLOW_UP_PLAN_STATUSES = ['activo', 'en_pausa', 'completado', 'cancelado'] as const
export type FollowUpPlanStatus = (typeof FOLLOW_UP_PLAN_STATUSES)[number]

/** Planes abiertos (admiten cambios y tareas). */
export const FOLLOW_UP_OPEN_PLAN_STATUSES: FollowUpPlanStatus[] = ['activo', 'en_pausa']

/** Transiciones permitidas de estado del plan. */
export const FOLLOW_UP_PLAN_TRANSITIONS: Record<FollowUpPlanStatus, FollowUpPlanStatus[]> = {
  activo: ['en_pausa', 'completado', 'cancelado'],
  en_pausa: ['activo', 'completado', 'cancelado'],
  completado: [],
  cancelado: []
}

export const FOLLOW_UP_TASK_TYPES = ['control', 'laboratorio', 'llamada', 'educacion', 'medicacion', 'visita_domiciliaria', 'otro'] as const
export type FollowUpTaskType = (typeof FOLLOW_UP_TASK_TYPES)[number]

/** Estados persistidos de la tarea. */
export const FOLLOW_UP_TASK_STORED_STATUSES = ['pendiente', 'realizada', 'omitida'] as const
export type FollowUpTaskStoredStatus = (typeof FOLLOW_UP_TASK_STORED_STATUSES)[number]

/** Estados expuestos: 'vencida' se calcula (pendiente con fecha objetivo pasada). */
export const FOLLOW_UP_TASK_STATUSES = ['pendiente', 'vencida', 'realizada', 'omitida'] as const
export type FollowUpTaskStatus = (typeof FOLLOW_UP_TASK_STATUSES)[number]

export const FOLLOW_UP_TASK_CLOSING_STATUSES = ['realizada', 'omitida'] as const
export type FollowUpTaskClosingStatus = (typeof FOLLOW_UP_TASK_CLOSING_STATUSES)[number]

export const FOLLOW_UP_TASKS_DEFAULT_LIMIT = 100
export const FOLLOW_UP_TASKS_MAX_LIMIT = 500
export const PORTAL_UPCOMING_TASKS_LIMIT = 20
