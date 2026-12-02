import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { toIsoDate } from 'src/common/utils/date.util'
import { FOLLOW_UP_OPEN_PLAN_STATUSES, FOLLOW_UP_TASKS_DEFAULT_LIMIT } from '../constants/follow-up.constants'
import { FollowUpActor, FollowUpTaskFilters } from '../interfaces/follow-up.interface'
import { FollowUpTask } from '../model/follow-up-task.entity'
import { CompleteFollowUpTaskRequestDto, CreateFollowUpTaskRequestDto } from '../dto/request/follow-up-task-request.dto'
import { FollowUpTaskResponseDto } from '../dto/response/follow-up-response.dto'
import { mapFollowUpTaskToDto } from '../mapper/follow-up-response.mapper'
import { FollowUpPlanService } from './follow-up-plan.service'

@Injectable()
export class FollowUpTaskService {
  constructor(
    @InjectRepository(FollowUpTask)
    private readonly taskRepository: Repository<FollowUpTask>,
    private readonly planService: FollowUpPlanService,
    private readonly auditService: AuditService
  ) {}

  async add(planId: string, dto: CreateFollowUpTaskRequestDto, actor: FollowUpActor): Promise<FollowUpTaskResponseDto> {
    const plan = await this.planService.getOrFail(planId, actor.tenantId)
    this.planService.assertOpen(plan)
    const assignedTo = dto.assignedTo ?? plan.responsibleUserId
    if (assignedTo !== plan.responsibleUserId) await this.planService.assertActiveMember(assignedTo, actor.tenantId)

    const saved = await this.auditService.audited(
      manager =>
        manager.withRepository(this.taskRepository).save(
          this.taskRepository.create({
            tenantId: actor.tenantId,
            planId: plan.id,
            patientId: plan.patientId,
            taskType: dto.taskType,
            title: dto.title,
            description: dto.description ?? null,
            dueDate: dto.dueDate,
            assignedTo,
            status: 'pendiente',
            createdBy: actor.userId
          })
        ),
      saved => ({
        action: 'CREATE',
        resourceType: 'follow_up_task',
        resourceId: saved.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        afterSummary: { planId: plan.id, taskType: saved.taskType, dueDate: saved.dueDate, assignedTo }
      })
    )
    return mapFollowUpTaskToDto(saved)
  }

  async complete(taskId: string, dto: CompleteFollowUpTaskRequestDto, actor: FollowUpActor): Promise<FollowUpTaskResponseDto> {
    const task = await this.taskRepository.findOne({ where: { id: taskId, tenantId: actor.tenantId }, relations: { plan: true } })
    if (!task) throw new NotFoundException('Follow-up task not found')
    if (task.status !== 'pendiente') throw new ConflictException(`Follow-up task is already ${task.status}`)
    if (!FOLLOW_UP_OPEN_PLAN_STATUSES.includes(task.plan.status)) throw new ConflictException(`Follow-up plan is ${task.plan.status}`)

    const wasOverdue = task.dueDate < toIsoDate(new Date())
    task.status = dto.status
    task.result = dto.result ?? null
    task.completedAt = new Date()
    task.completedBy = actor.userId
    await this.auditService.audited(
      manager => manager.withRepository(this.taskRepository).save(task),
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'follow_up_task',
        resourceId: task.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        beforeSummary: { status: wasOverdue ? 'vencida' : 'pendiente' },
        afterSummary: { status: task.status }
      })
    )
    return mapFollowUpTaskToDto(task)
  }

  /** Bandeja de seguimiento activo: por defecto, tareas pendientes y vencidas. */
  async list(tenantId: string, filters: FollowUpTaskFilters = {}): Promise<FollowUpTaskResponseDto[]> {
    const query = this.taskRepository
      .createQueryBuilder('task')
      .innerJoinAndSelect('task.plan', 'plan')
      .where('task.tenant_id = :tenantId', { tenantId })
    if (filters.assignedTo) query.andWhere('task.assigned_to = :assignedTo', { assignedTo: filters.assignedTo })
    if (filters.patientId) query.andWhere('task.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.facilityId) query.andWhere('plan.facility_id = :facilityId', { facilityId: filters.facilityId })
    if (filters.dueBefore) query.andWhere('task.due_date <= :dueBefore', { dueBefore: filters.dueBefore })

    switch (filters.status) {
      case 'pendiente':
        query.andWhere("task.status = 'pendiente'").andWhere('task.due_date >= CURRENT_DATE')
        break
      case 'vencida':
        query.andWhere("task.status = 'pendiente'").andWhere('task.due_date < CURRENT_DATE')
        break
      case 'realizada':
      case 'omitida':
        query.andWhere('task.status = :status', { status: filters.status })
        break
      default:
        // Abiertas: solo de planes activos o en pausa
        query.andWhere("task.status = 'pendiente'").andWhere('plan.status IN (:...open)', { open: FOLLOW_UP_OPEN_PLAN_STATUSES })
    }

    const tasks = await query
      .orderBy('task.dueDate', 'ASC')
      .addOrderBy('task.createdAt', 'ASC')
      .take(filters.limit ?? FOLLOW_UP_TASKS_DEFAULT_LIMIT)
      .getMany()
    const today = toIsoDate(new Date())
    return tasks.map(task => mapFollowUpTaskToDto(task, today))
  }
}
