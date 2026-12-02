export const INDICATOR_PERMISSIONS = { READ: 'indicator:read', WRITE: 'indicator:write', RUN: 'indicator:run' } as const
export const FINANCIAL_PERMISSION = 'report:financial'

export const INDICATOR_UNITS = ['percent', 'hours', 'count', 'ratio'] as const
export const GOOD_DIRECTIONS = ['higher', 'lower'] as const
export const SNAPSHOT_STATUSES = ['green', 'yellow', 'red', 'no_data', 'no_target'] as const

/** Fuentes de cálculo registradas en código (conjunto cerrado, igual al CHECK de la BD). */
export const INDICATOR_SOURCES = [
  'appointment_no_show_rate',
  'bed_occupancy',
  'lab_tat_hours',
  'overdue_receivables_pct',
  'shift_coverage_pct',
  'preventive_maintenance_compliance_pct',
  'purchase_delivery_compliance_pct'
] as const
export type IndicatorSource = (typeof INDICATOR_SOURCES)[number]

export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200
/** Duración máxima de un periodo de cálculo (días). */
export const MAX_PERIOD_DAYS = 366
export const MAX_SERIES_POINTS = 120
