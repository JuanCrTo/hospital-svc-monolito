export const REPORT_PERMISSIONS = { READ: 'report:read', FINANCIAL: 'report:financial' } as const
export const REPORT_KINDS = ['care', 'financial', 'logistics', 'hr'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]
/** Límite de rango por defecto (días); configurable con REPORTS_MAX_RANGE_DAYS. */
export const DEFAULT_MAX_RANGE_DAYS = 366
export const DEFAULT_EXPIRING_DAYS = 90
export const MAX_EXPIRING_DAYS = 730
export const AGING_BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'] as const
