import { LabSection, LabSpecimenStatus } from '../constants/lab.constants'

/** Actor del laboratorio (desde el AuthContext). */
export interface LabActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface LabCatalogFilters {
  section?: LabSection
  active?: boolean
  search?: string
}

export interface LabSpecimenFilters {
  orderId?: string
  status?: LabSpecimenStatus
}

export type LabInterpretation = 'normal' | 'abnormal' | 'critical' | 'unknown'
