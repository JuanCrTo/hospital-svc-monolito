export const EQUIPMENT_CATEGORIES = [
  'diagnostic_imaging',
  'life_support',
  'monitoring',
  'laboratory',
  'surgical',
  'therapeutic',
  'sterilization',
  'rehabilitation',
  'dental',
  'general',
  'it_support',
  'other'
] as const
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number]

/** Clasificación de riesgo del dispositivo médico (I bajo, IIa moderado, IIb alto, III muy alto). */
export const EQUIPMENT_RISK_CLASSES = ['I', 'IIa', 'IIb', 'III'] as const
export type EquipmentRiskClass = (typeof EQUIPMENT_RISK_CLASSES)[number]

export const EQUIPMENT_STATUSES = ['active', 'in_maintenance', 'out_of_service', 'decommissioned'] as const
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number]
/** Estados que se pueden fijar con el endpoint de estado (la baja tiene su propio permiso y endpoint). */
export const EQUIPMENT_SETTABLE_STATUSES = ['active', 'in_maintenance', 'out_of_service'] as const

export const CERTIFICATION_KINDS = ['calibration', 'certification', 'safety_inspection', 'metrological_verification'] as const
export type CertificationKind = (typeof CERTIFICATION_KINDS)[number]

export const DEFAULT_ALERT_DAYS = 30
export const MAX_ALERT_DAYS = 365
export const DEFAULT_PAGE_SIZE = 100
export const MAX_PAGE_SIZE = 500
export const MAX_EXPORT_ROWS = 20000
