import { ShiftAssignmentView, ShiftPeriodView, ShiftSwapView, ShiftTemplateView } from '../interfaces/shift.interface'

type Row = Record<string, any>

const hhmm = (value: string): string => String(value).slice(0, 5)

export const mapTemplate = (r: Row): ShiftTemplateView => ({
  id: r.id,
  facilityId: r.facility_id,
  departmentId: r.department_id,
  code: r.code,
  name: r.name,
  shiftType: r.shift_type,
  startTime: hhmm(r.start_time),
  endTime: hhmm(r.end_time),
  crossesMidnight: r.crosses_midnight,
  minStaff: r.min_staff,
  color: r.color,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

export const mapAssignment = (r: Row): ShiftAssignmentView => ({
  id: r.id,
  facilityId: r.facility_id,
  departmentId: r.department_id,
  employeeId: r.employee_id,
  employeeName: r.employee_name ?? undefined,
  employeeCode: r.employee_code ?? undefined,
  templateId: r.template_id,
  templateCode: r.template_code ?? undefined,
  templateName: r.template_name ?? undefined,
  shiftDate: typeof r.shift_date === 'string' ? r.shift_date : new Date(r.shift_date).toISOString().slice(0, 10),
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  status: r.status,
  published: r.published ?? false,
  notes: r.notes,
  confirmedAt: r.confirmed_at,
  cancellationReason: r.cancellation_reason,
  canceledAt: r.canceled_at,
  createdAt: r.created_at
})

export const mapSwap = (r: Row): ShiftSwapView => ({
  id: r.id,
  facilityId: r.facility_id,
  shiftAId: r.shift_a_id,
  shiftBId: r.shift_b_id,
  employeeAId: r.employee_a_id,
  employeeBId: r.employee_b_id,
  status: r.status,
  reason: r.reason,
  requestedBy: r.requested_by,
  acceptedBy: r.accepted_by,
  acceptedAt: r.accepted_at,
  decidedBy: r.decided_by,
  decidedAt: r.decided_at,
  decisionNote: r.decision_note,
  createdAt: r.created_at
})

export const mapPeriod = (r: Row): ShiftPeriodView => ({
  id: r.id,
  facilityId: r.facility_id,
  departmentId: r.department_id,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  status: r.status,
  publishedBy: r.published_by,
  publishedAt: r.published_at,
  createdAt: r.created_at
})
