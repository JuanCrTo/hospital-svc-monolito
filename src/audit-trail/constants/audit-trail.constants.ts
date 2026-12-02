export const AUDIT_ACTIONS = ['READ', 'CREATE', 'UPDATE', 'DELETE', 'STATE_CHANGE', 'EXPORT', 'PRINT'] as const
export type AuditTrailAction = (typeof AUDIT_ACTIONS)[number]

export const AUDIT_READ_PERMISSION = 'audit:read'
export const AUDIT_EXPORT_PERMISSION = 'audit:export'

export const AUDIT_DEFAULT_WINDOW_HOURS = 24
export const AUDIT_MAX_RANGE_DAYS = 92
export const AUDIT_DEFAULT_LIMIT = 50
export const AUDIT_MAX_LIMIT = 200
export const AUDIT_EXPORT_MAX_ROWS = 50000
export const AUDIT_TOP_ACTORS = 10

/** Zona horaria y franja de "fuera de horario" (22:00–06:00). */
export const AUDIT_TIMEZONE = 'America/Bogota'
export const AUDIT_OFF_HOURS_START = 22
export const AUDIT_OFF_HOURS_END = 6

export const AUDIT_IMMUTABLE_TRIGGER = 'trg_audit_logs_immutable'
