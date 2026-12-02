export const AUTHORIZATION_SERVICE_TYPES = [
  'consultation',
  'laboratory',
  'imaging',
  'procedure',
  'surgery',
  'medication',
  'hospitalization',
  'therapy',
  'other'
] as const
export type AuthorizationServiceType = (typeof AUTHORIZATION_SERVICE_TYPES)[number]

/** `consumed`: la cantidad aprobada ya se facturó por completo. */
export const AUTHORIZATION_STATUSES = ['requested', 'in_review', 'approved', 'consumed', 'rejected', 'cancelled'] as const
export type AuthorizationStatus = (typeof AUTHORIZATION_STATUSES)[number]

/** Estados que aún esperan decisión. */
export const PENDING_AUTHORIZATION_STATUSES: AuthorizationStatus[] = ['requested', 'in_review']

export const AUTHORIZATION_CHANNELS = ['portal', 'staff'] as const
export type AuthorizationChannel = (typeof AUTHORIZATION_CHANNELS)[number]

export const AUTHORIZATION_NUMBER_PREFIX = 'AUT'
