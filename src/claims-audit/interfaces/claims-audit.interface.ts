import { ClaimFilingStatus, GlosaConceptCode, GlosaStatus, PrecheckSeverity } from '../constants/claims-audit.constants'

/** Actor administrativo (tenant obligatorio; la sede es opcional). */
export interface ClaimsActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface ClaimFilingFilters {
  status?: ClaimFilingStatus
  payerId?: string
  from?: string
  to?: string
  page?: number
  limit?: number
}

export interface GlosaFilters {
  filingId?: string
  invoiceId?: string
  status?: GlosaStatus
  conceptCode?: GlosaConceptCode
  overdue?: boolean
}

export interface PrecheckFinding {
  severity: PrecheckSeverity
  code: string
  message: string
  invoiceId: string | null
}

export interface ClaimsMetricsFilters {
  from?: string
  to?: string
  payerId?: string
}
