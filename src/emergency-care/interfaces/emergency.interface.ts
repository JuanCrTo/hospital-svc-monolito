import { EmergencyVisitStatus } from '../constants/emergency.constants'

/** Contexto de sede obligatorio para operar urgencias. */
export interface EmergencyScope {
  tenantId: string
  facilityId: string
  userId: string
}

export interface EmergencyVisitFilters {
  status?: EmergencyVisitStatus
  patientId?: string
  from?: string
  to?: string
}
