import { FollowUpCategory, FollowUpPlanStatus, FollowUpTaskStatus } from '../constants/follow-up.constants'
import { TimelineEventType } from '../constants/timeline.constants'

export interface FollowUpActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface FollowUpPlanFilters {
  patientId?: string
  status?: FollowUpPlanStatus
  category?: FollowUpCategory
  responsibleUserId?: string
  facilityId?: string
}

export interface FollowUpTaskFilters {
  assignedTo?: string
  patientId?: string
  facilityId?: string
  dueBefore?: string
  status?: FollowUpTaskStatus
  limit?: number
}

export interface TimelineFilters {
  from?: Date
  to?: Date
  types: TimelineEventType[]
  limit: number
}

/** Fila cruda devuelta por las consultas de la línea de tiempo. */
export interface TimelineRow {
  id: string
  occurred_at: Date | string
  title: string | null
  summary: string | null
  status: string | null
  facility_id: string | null
  encounter_id: string | null
}
