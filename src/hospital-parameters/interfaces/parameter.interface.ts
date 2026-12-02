export interface ParameterActor {
  userId: string
  tenantId: string
  /** Sede activa del token (null si el token no tiene sede). */
  facilityId: string | null
}
