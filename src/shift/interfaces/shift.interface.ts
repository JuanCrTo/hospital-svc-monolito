import { ShiftAssignmentStatus, ShiftPeriodStatus, ShiftSwapStatus, ShiftTemplateStatus, ShiftType } from '../constants/shift.constants'

/** Contexto del solicitante (hospital y sede activos del token). */
export interface ShiftActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface ShiftTemplateView {
  id: string
  facilityId: string | null
  departmentId: string | null
  code: string
  name: string
  shiftType: ShiftType
  startTime: string
  endTime: string
  crossesMidnight: boolean
  minStaff: number
  color: string | null
  status: ShiftTemplateStatus
  createdAt: Date
  updatedAt: Date
}

export interface ShiftAssignmentView {
  id: string
  facilityId: string
  departmentId: string | null
  employeeId: string
  employeeName?: string
  employeeCode?: string
  templateId: string
  templateCode?: string
  templateName?: string
  shiftDate: string
  startsAt: Date
  endsAt: Date
  status: ShiftAssignmentStatus
  published: boolean
  notes: string | null
  confirmedAt: Date | null
  cancellationReason: string | null
  canceledAt: Date | null
  createdAt: Date
}

export interface ShiftSwapView {
  id: string
  facilityId: string
  shiftAId: string
  shiftBId: string
  employeeAId: string
  employeeBId: string
  status: ShiftSwapStatus
  reason: string | null
  requestedBy: string
  acceptedBy: string | null
  acceptedAt: Date | null
  decidedBy: string | null
  decidedAt: Date | null
  decisionNote: string | null
  createdAt: Date
}

export interface ShiftPeriodView {
  id: string
  facilityId: string
  departmentId: string | null
  periodStart: string
  periodEnd: string
  status: ShiftPeriodStatus
  publishedBy: string | null
  publishedAt: Date | null
  createdAt: Date
}
