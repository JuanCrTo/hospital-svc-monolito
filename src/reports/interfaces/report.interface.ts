export interface ReportActor {
  userId: string
  tenantId: string
  facilityId: string
}

/** Alcance ya validado de una consulta: rango inclusivo en fechas de calendario y sedes autorizadas. */
export interface ReportScope {
  tenantId: string
  from: string
  to: string
  facilityIds: string[]
  /** El usuario tiene `report:financial` en TODAS las sedes consultadas. */
  includeMoney: boolean
}

export type Json = Record<string, unknown>
