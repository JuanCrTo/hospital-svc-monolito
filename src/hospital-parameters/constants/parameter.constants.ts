export const PARAMETER_VALUE_TYPES = ['string', 'int', 'decimal', 'bool', 'enum', 'json'] as const
export type ParameterValueType = (typeof PARAMETER_VALUE_TYPES)[number]

export const PARAMETER_SCOPES = ['hospital', 'facility'] as const
export type ParameterScope = (typeof PARAMETER_SCOPES)[number]

export const PARAMETER_REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const

export const PARAMETER_PERMISSIONS = {
  READ: 'parameter:read',
  WRITE: 'parameter:write',
  APPROVE: 'parameter:approve'
} as const

export const PARAMETER_CODE_PATTERN = /^[a-z][a-z0-9_.]{2,79}$/
export const MAX_PARAMETER_PAGE_SIZE = 200
export const DEFAULT_PROFILE_CHANGE_REASON = 'Registro inicial del perfil institucional'
