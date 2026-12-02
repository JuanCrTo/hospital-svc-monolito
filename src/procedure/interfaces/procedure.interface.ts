import { ProcedureStatus } from '../constants/procedure.constants'

export interface ProcedureFilters {
  patientId?: string
  encounterId?: string
  status?: ProcedureStatus
  professionalId?: string
  from?: string
  to?: string
}

/** Actor del personal que opera sobre un procedimiento. */
export interface ProcedureActor {
  tenantId: string
  facilityId: string | null
  userId: string
}
