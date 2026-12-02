export const SHIFT_TYPES = ['diurno', 'nocturno', 'mixto', 'guardia', 'otro'] as const
export type ShiftType = (typeof SHIFT_TYPES)[number]

export const SHIFT_TEMPLATE_STATUSES = ['active', 'inactive'] as const
export type ShiftTemplateStatus = (typeof SHIFT_TEMPLATE_STATUSES)[number]

export const SHIFT_ASSIGNMENT_STATUSES = ['planned', 'confirmed', 'completed', 'absent', 'cancelled'] as const
export type ShiftAssignmentStatus = (typeof SHIFT_ASSIGNMENT_STATUSES)[number]
/** Estados que ocupan el tiempo del empleado (los respalda la restricción EXCLUDE de la BD). */
export const SHIFT_ACTIVE_STATUSES: ShiftAssignmentStatus[] = ['planned', 'confirmed', 'completed']

export const SHIFT_SWAP_STATUSES = ['proposed', 'accepted', 'approved', 'rejected', 'declined', 'cancelled'] as const
export type ShiftSwapStatus = (typeof SHIFT_SWAP_STATUSES)[number]

export const SHIFT_PERIOD_STATUSES = ['draft', 'published'] as const
export type ShiftPeriodStatus = (typeof SHIFT_PERIOD_STATUSES)[number]

/** Valores por defecto de los parámetros por hospital (configurables; no son un dato legal). */
export const SHIFT_DEFAULTS = { minRestMinutes: 660, maxWeeklyMinutes: 2880, nightStart: '19:00', nightEnd: '06:00' } as const

/** Rango máximo de las consultas de cobertura y horas (días). */
export const SHIFT_MAX_REPORT_DAYS = 62

export const SHIFT_PERMISSIONS = { READ: 'shift:read', WRITE: 'shift:write', APPROVE: 'shift:approve' } as const
