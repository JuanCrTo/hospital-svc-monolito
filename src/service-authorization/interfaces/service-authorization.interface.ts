import { AuthorizationChannel, AuthorizationServiceType, AuthorizationStatus } from '../constants/service-authorization.constants'

export interface AuthorizationFilters {
  patientId?: string
  status?: AuthorizationStatus
  serviceType?: AuthorizationServiceType
}

export interface CreateAuthorizationInput {
  tenantId: string
  patientId: string
  requestedBy: string
  channel: AuthorizationChannel
  serviceType: AuthorizationServiceType
  serviceCode: string
  serviceName: string
  quantity?: number
  justification: string
  insuranceCoverageId?: string
  orderId?: string
}
