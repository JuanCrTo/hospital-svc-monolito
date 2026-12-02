import { ReferralPriority, ReferralStatus, ReferralType } from '../constants/referral.constants'

export interface ReferralFilters {
  patientId?: string
  status?: ReferralStatus
  priority?: ReferralPriority
  type?: ReferralType
  from?: string
  to?: string
}

/** Actor del personal asistencial que opera la remisión. */
export interface ReferralActor {
  userId: string
  tenantId: string
  facilityId: string
}
