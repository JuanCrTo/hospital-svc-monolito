import { toIsoDate } from 'src/common/utils/date.util'
import { FollowUpTaskStatus } from '../constants/follow-up.constants'
import { FollowUpPlan } from '../model/follow-up-plan.entity'
import { FollowUpTask } from '../model/follow-up-task.entity'
import { FollowUpPlanResponseDto, FollowUpTaskResponseDto } from '../dto/response/follow-up-response.dto'

/** Estado efectivo: una tarea pendiente con fecha objetivo pasada se expone como 'vencida'. */
export function effectiveTaskStatus(task: Pick<FollowUpTask, 'status' | 'dueDate'>, today: string = toIsoDate(new Date())): FollowUpTaskStatus {
  if (task.status === 'pendiente' && task.dueDate < today) return 'vencida'
  return task.status
}

export function mapFollowUpTaskToDto(task: FollowUpTask, today?: string): FollowUpTaskResponseDto {
  return {
    id: task.id,
    planId: task.planId,
    patientId: task.patientId,
    taskType: task.taskType,
    title: task.title,
    description: task.description,
    dueDate: task.dueDate,
    assignedTo: task.assignedTo,
    status: effectiveTaskStatus(task, today),
    result: task.result,
    completedAt: task.completedAt,
    completedBy: task.completedBy,
    ...(task.plan ? { planTitle: task.plan.title } : {}),
    createdAt: task.createdAt
  }
}

export function mapFollowUpPlanToDto(plan: FollowUpPlan): FollowUpPlanResponseDto {
  const today = toIsoDate(new Date())
  return {
    id: plan.id,
    patientId: plan.patientId,
    facilityId: plan.facilityId,
    encounterId: plan.encounterId,
    category: plan.category,
    title: plan.title,
    goal: plan.goal,
    diagnosisCode: plan.diagnosisCode,
    diagnosisDescription: plan.diagnosisDescription,
    responsibleUserId: plan.responsibleUserId,
    startDate: plan.startDate,
    expectedEndDate: plan.expectedEndDate,
    status: plan.status,
    statusReason: plan.statusReason,
    closedAt: plan.closedAt,
    createdBy: plan.createdBy,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
    ...(plan.tasks
      ? {
          tasks: [...plan.tasks]
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .map(task => mapFollowUpTaskToDto({ ...task, plan: undefined } as FollowUpTask, today))
        }
      : {})
  }
}
