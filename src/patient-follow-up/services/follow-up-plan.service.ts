import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { toIsoDate } from 'src/common/utils/date.util'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { FOLLOW_UP_OPEN_PLAN_STATUSES, FOLLOW_UP_PLAN_TRANSITIONS, PORTAL_UPCOMING_TASKS_LIMIT } from '../constants/follow-up.constants'
import { FollowUpActor, FollowUpPlanFilters } from '../interfaces/follow-up.interface'
import { FollowUpPlan } from '../model/follow-up-plan.entity'
import { FollowUpTask } from '../model/follow-up-task.entity'
import {
  ChangeFollowUpPlanStatusRequestDto,
  CreateFollowUpPlanRequestDto,
  UpdateFollowUpPlanRequestDto
} from '../dto/request/follow-up-plan-request.dto'
import { FollowUpPlanResponseDto, PortalFollowUpResponseDto } from '../dto/response/follow-up-response.dto'
import { mapFollowUpPlanToDto, mapFollowUpTaskToDto } from '../mapper/follow-up-response.mapper'

@Injectable()
export class FollowUpPlanService {
  constructor(
    @InjectRepository(FollowUpPlan)
    private readonly planRepository: Repository<FollowUpPlan>,
    @InjectRepository(FollowUpTask)
    private readonly taskRepository: Repository<FollowUpTask>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly portalPatientService: PortalPatientService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateFollowUpPlanRequestDto, actor: FollowUpActor): Promise<FollowUpPlanResponseDto> {
    await this.portalPatientService.assertPatientExists(dto.patientId, actor.tenantId)
    let facilityId = actor.facilityId
    if (dto.encounterId) {
      const encounter = await this.encounterRepository.findOne({
        where: { id: dto.encounterId, tenantId: actor.tenantId },
        select: { id: true, patientId: true, facilityId: true }
      })
      if (!encounter) throw new NotFoundException('Encounter not found')
      if (encounter.patientId !== dto.patientId) throw new BadRequestException('Encounter does not belong to the patient')
      facilityId = encounter.facilityId
    }

    const responsibleUserId = dto.responsibleUserId ?? actor.userId
    const assignees = new Set([responsibleUserId, ...(dto.tasks ?? []).map(task => task.assignedTo ?? responsibleUserId)])
    for (const userId of assignees) await this.assertActiveMember(userId, actor.tenantId)

    const startDate = dto.startDate ?? toIsoDate(new Date())
    this.assertDateRange(startDate, dto.expectedEndDate)

    const saved = await this.auditService.audited(
      async manager => {
        const planRepository = manager.getRepository(FollowUpPlan)
        const plan = await planRepository.save(
          planRepository.create({
            tenantId: actor.tenantId,
            facilityId,
            patientId: dto.patientId,
            encounterId: dto.encounterId ?? null,
            category: dto.category,
            title: dto.title,
            goal: dto.goal,
            diagnosisCode: dto.diagnosisCode ?? null,
            diagnosisDescription: dto.diagnosisDescription ?? null,
            responsibleUserId,
            startDate,
            expectedEndDate: dto.expectedEndDate ?? null,
            status: 'activo',
            createdBy: actor.userId
          })
        )
        if (dto.tasks?.length) {
          const taskRepository = manager.getRepository(FollowUpTask)
          plan.tasks = await taskRepository.save(
            dto.tasks.map(task =>
              taskRepository.create({
                tenantId: actor.tenantId,
                planId: plan.id,
                patientId: plan.patientId,
                taskType: task.taskType,
                title: task.title,
                description: task.description ?? null,
                dueDate: task.dueDate,
                assignedTo: task.assignedTo ?? responsibleUserId,
                status: 'pendiente',
                createdBy: actor.userId
              })
            )
          )
        } else {
          plan.tasks = []
        }
        return plan
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'follow_up_plan',
        resourceId: saved.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        afterSummary: { patientId: saved.patientId, category: saved.category, diagnosisCode: saved.diagnosisCode, tasks: saved.tasks.length }
      })
    )

    if (dto.notifyPatient !== false) {
      await this.notificationService.notifyPatientSafely({
        tenantId: saved.tenantId,
        patientId: saved.patientId,
        type: 'follow_up',
        title: 'Nuevo plan de seguimiento',
        body: `Tu equipo de salud creó el plan "${saved.title}". Consulta tus próximas actividades en el portal.`,
        link: '/portal/health/follow-ups',
        resourceType: 'follow_up_plan',
        resourceId: saved.id
      })
    }
    return mapFollowUpPlanToDto(saved)
  }

  async list(tenantId: string, filters: FollowUpPlanFilters = {}): Promise<FollowUpPlanResponseDto[]> {
    const query = this.planRepository.createQueryBuilder('plan').where('plan.tenant_id = :tenantId', { tenantId })
    if (filters.patientId) query.andWhere('plan.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.status) query.andWhere('plan.status = :status', { status: filters.status })
    if (filters.category) query.andWhere('plan.category = :category', { category: filters.category })
    if (filters.responsibleUserId) query.andWhere('plan.responsible_user_id = :responsible', { responsible: filters.responsibleUserId })
    if (filters.facilityId) query.andWhere('plan.facility_id = :facilityId', { facilityId: filters.facilityId })
    const plans = await query.orderBy('plan.created_at', 'DESC').getMany()
    return plans.map(plan => mapFollowUpPlanToDto(plan))
  }

  async findById(id: string, actor: FollowUpActor): Promise<FollowUpPlanResponseDto> {
    const plan = await this.getOrFail(id, actor.tenantId, true)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'follow_up_plan',
      resourceId: plan.id,
      tenantId: actor.tenantId,
      actorUserId: actor.userId
    })
    return mapFollowUpPlanToDto(plan)
  }

  async update(id: string, dto: UpdateFollowUpPlanRequestDto, actor: FollowUpActor): Promise<FollowUpPlanResponseDto> {
    const plan = await this.getOrFail(id, actor.tenantId)
    this.assertOpen(plan)
    if (dto.responsibleUserId && dto.responsibleUserId !== plan.responsibleUserId) {
      await this.assertActiveMember(dto.responsibleUserId, actor.tenantId)
    }
    const before = {
      title: plan.title,
      responsibleUserId: plan.responsibleUserId,
      expectedEndDate: plan.expectedEndDate,
      diagnosisCode: plan.diagnosisCode
    }
    const expectedEndDate = dto.expectedEndDate ?? plan.expectedEndDate
    this.assertDateRange(plan.startDate, expectedEndDate ?? undefined)

    Object.assign(plan, {
      title: dto.title ?? plan.title,
      goal: dto.goal ?? plan.goal,
      diagnosisCode: dto.diagnosisCode ?? plan.diagnosisCode,
      diagnosisDescription: dto.diagnosisDescription ?? plan.diagnosisDescription,
      responsibleUserId: dto.responsibleUserId ?? plan.responsibleUserId,
      expectedEndDate
    })
    await this.auditService.audited(
      manager => manager.withRepository(this.planRepository).save(plan),
      () => ({
        action: 'UPDATE',
        resourceType: 'follow_up_plan',
        resourceId: plan.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        beforeSummary: before,
        afterSummary: {
          title: plan.title,
          responsibleUserId: plan.responsibleUserId,
          expectedEndDate: plan.expectedEndDate,
          diagnosisCode: plan.diagnosisCode
        }
      })
    )
    return mapFollowUpPlanToDto(await this.getOrFail(id, actor.tenantId, true))
  }

  async changeStatus(id: string, dto: ChangeFollowUpPlanStatusRequestDto, actor: FollowUpActor): Promise<FollowUpPlanResponseDto> {
    const plan = await this.getOrFail(id, actor.tenantId)
    if (!FOLLOW_UP_PLAN_TRANSITIONS[plan.status].includes(dto.status)) {
      throw new ConflictException(`Cannot change follow-up plan from ${plan.status} to ${dto.status}`)
    }
    if (dto.status === 'cancelado' && !dto.reason) throw new BadRequestException('reason is required to cancel a follow-up plan')

    const previous = plan.status
    plan.status = dto.status
    plan.statusReason = dto.reason ?? null
    plan.closedAt = FOLLOW_UP_OPEN_PLAN_STATUSES.includes(dto.status) ? null : new Date()
    await this.auditService.audited(
      manager => manager.withRepository(this.planRepository).save(plan),
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'follow_up_plan',
        resourceId: plan.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        beforeSummary: { status: previous },
        afterSummary: { status: plan.status, reason: plan.statusReason }
      })
    )
    return mapFollowUpPlanToDto(await this.getOrFail(id, actor.tenantId, true))
  }

  /** Resumen de solo lectura para el portal: planes abiertos y próximas tareas del propio paciente. */
  async portalSummary(patientId: string, tenantId: string, userId: string): Promise<PortalFollowUpResponseDto> {
    const plans = await this.planRepository
      .createQueryBuilder('plan')
      .where('plan.tenant_id = :tenantId', { tenantId })
      .andWhere('plan.patient_id = :patientId', { patientId })
      .andWhere('plan.status IN (:...statuses)', { statuses: FOLLOW_UP_OPEN_PLAN_STATUSES })
      .orderBy('plan.start_date', 'DESC')
      .getMany()
    const tasks = await this.taskRepository
      .createQueryBuilder('task')
      .innerJoinAndSelect('task.plan', 'plan')
      .where('task.tenant_id = :tenantId', { tenantId })
      .andWhere('task.patient_id = :patientId', { patientId })
      .andWhere("task.status = 'pendiente'")
      .andWhere('plan.status IN (:...statuses)', { statuses: FOLLOW_UP_OPEN_PLAN_STATUSES })
      .orderBy('task.due_date', 'ASC')
      .limit(PORTAL_UPCOMING_TASKS_LIMIT)
      .getMany()

    await this.auditService.record({
      action: 'READ',
      resourceType: 'follow_up_plan',
      tenantId,
      actorUserId: userId,
      afterSummary: { patientId, portal: true }
    })
    const today = toIsoDate(new Date())
    return { plans: plans.map(plan => mapFollowUpPlanToDto(plan)), upcomingTasks: tasks.map(task => mapFollowUpTaskToDto(task, today)) }
  }

  async getOrFail(id: string, tenantId: string, withTasks = false): Promise<FollowUpPlan> {
    const plan = await this.planRepository.findOne({ where: { id, tenantId }, relations: withTasks ? { tasks: true } : undefined })
    if (!plan) throw new NotFoundException('Follow-up plan not found')
    return plan
  }

  assertOpen(plan: FollowUpPlan): void {
    if (!FOLLOW_UP_OPEN_PLAN_STATUSES.includes(plan.status)) throw new ConflictException(`Follow-up plan is ${plan.status}`)
  }

  /** El responsable debe ser miembro activo del tenant. */
  async assertActiveMember(userId: string, tenantId: string): Promise<void> {
    const exists = await this.membershipRepository.exists({ where: { userId, tenantId, status: 'active' } })
    if (!exists) throw new BadRequestException(`User ${userId} is not an active member of this tenant`)
  }

  private assertDateRange(startDate: string, expectedEndDate?: string): void {
    if (expectedEndDate && expectedEndDate < startDate) throw new BadRequestException('expectedEndDate must be on or after startDate')
  }
}
