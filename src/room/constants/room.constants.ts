export const ROOM_TYPES = [
  'general_consultation',
  'specialty',
  'procedures',
  'sample_collection',
  'dressings',
  'dental',
  'vaccination',
  'triage',
  'therapy',
  'imaging',
  'other'
] as const
export type RoomType = (typeof ROOM_TYPES)[number]

export const ROOM_STATUSES = ['active', 'maintenance', 'inactive'] as const
export type RoomStatus = (typeof ROOM_STATUSES)[number]

/** Estados de cita que ocupan un consultorio. */
export const ROOM_BLOCKING_APPOINTMENT_STATUSES = ['scheduled', 'checked_in'] as const
/** Estados que cuentan como horas utilizadas en la ocupación. */
export const ROOM_UTILIZATION_APPOINTMENT_STATUSES = ['scheduled', 'checked_in', 'completed'] as const

export const MAX_ROOM_AVAILABILITY_DAYS = 31
export const MAX_ROOM_UTILIZATION_DAYS = 92
export const DEFAULT_ROOM_AVAILABILITY_DAYS = 6
export const DEFAULT_PROBE_MINUTES = 30
