import { PayerStatus, PayerType } from '../constants/payer.constants'

export interface PayerActor {
  tenantId: string
  userId: string
  facilityId: string | null
}

export interface PayerFilters {
  type?: PayerType
  status?: PayerStatus
  search?: string
}
