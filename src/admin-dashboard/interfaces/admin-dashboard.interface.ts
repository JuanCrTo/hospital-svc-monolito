export interface DashboardActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

/** Alcance ya validado: sedes consultables y si incluye lo que no pertenece a una sede concreta (todo el hospital). */
export interface DashboardScope {
  tenantId: string
  facilityIds: string[]
  /** Sin filtro de sede: usuario con el permiso a nivel hospital y sin pedir una sede específica. */
  hospitalWide: boolean
}

export type Json = Record<string, unknown>
export type Unavailable = { available: false; reason: string }
