export const SPECIALTY_STATUSES = ['active', 'inactive'] as const
export type SpecialtyStatus = (typeof SPECIALTY_STATUSES)[number]

export const PROVIDER_PROFILE_STATUSES = ['active', 'inactive'] as const
export type ProviderProfileStatus = (typeof PROVIDER_PROFILE_STATUSES)[number]

/** Ventana máxima (en días) que se puede consultar de disponibilidad. */
export const MAX_AVAILABILITY_DAYS = 31
export const DEFAULT_AVAILABILITY_DAYS = 14

/** Estados de cita que ocupan la agenda del profesional. */
export const BLOCKING_APPOINTMENT_STATUSES = ['scheduled', 'checked_in'] as const
