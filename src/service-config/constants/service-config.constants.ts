export const SERVICE_TYPES = [
  'outpatient',
  'emergency',
  'hospitalization',
  'laboratory',
  'pharmacy',
  'imaging',
  'surgery',
  'intensive_care',
  'rehabilitation',
  'dental',
  'telemedicine',
  'other'
] as const
export type ServiceType = (typeof SERVICE_TYPES)[number]

export const SERVICE_STATUSES = ['active', 'inactive'] as const
export type ServiceStatus = (typeof SERVICE_STATUSES)[number]

/** Módulos de la plataforma que se pueden activar/desactivar (conjunto cerrado; la BD lo repite en un CHECK). */
export const PLATFORM_MODULES = [
  'appointments',
  'clinical',
  'emergency',
  'hospitalization',
  'laboratory',
  'pharmacy',
  'billing',
  'claims',
  'receivables',
  'payroll',
  'shifts',
  'rooms',
  'equipment',
  'maintenance',
  'suppliers',
  'purchasing',
  'reports',
  'portal',
  'pqrs',
  'referrals'
] as const
export type PlatformModule = (typeof PLATFORM_MODULES)[number]

export const FLAG_SCOPES = ['hospital', 'facility'] as const
export type FlagScope = (typeof FLAG_SCOPES)[number]

export const DEFAULT_PAGE_SIZE = 100
export const MAX_PAGE_SIZE = 500
export const MAX_SCHEDULE_SLOTS = 56
