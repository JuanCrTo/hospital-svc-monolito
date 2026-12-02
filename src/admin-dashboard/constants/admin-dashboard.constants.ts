export const ADMIN_DASHBOARD_PERMISSIONS = { READ: 'admin_dashboard:read' } as const
/** Rango máximo (días) de la consulta de uso; configurable con ADMIN_DASHBOARD_MAX_RANGE_DAYS. */
export const DEFAULT_USAGE_MAX_RANGE_DAYS = 92
export const DEFAULT_USAGE_RANGE_DAYS = 7
export const MAX_SECURITY_HOURS = 720
export const DEFAULT_SECURITY_HOURS = 24
export const RECENT_SECURITY_EVENTS_LIMIT = 20
export const MAX_USAGE_MODULES = 30
export const AUDIT_RESOURCE = 'admin_dashboard'
export const HOSPITAL_SCOPE_REQUIRED = 'Requiere alcance de todo el hospital (rol con el permiso a nivel hospital, sin filtrar por sede)'
