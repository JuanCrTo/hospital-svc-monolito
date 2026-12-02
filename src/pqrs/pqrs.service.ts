import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditRecord, AuditService } from 'src/common/logging/audit/audit.service'
import { SequenceService } from 'src/common/sequence/sequence.service'
import { addBusinessDays, toIsoDate } from 'src/common/utils/date.util'
import { Facility } from 'src/facility/model/facility.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import {
  PQRS_CONVERSATION_STATUSES,
  PQRS_NUMBER_PREFIX,
  PQRS_OPEN_STATUSES,
  PQRS_RESPONSE_BUSINESS_DAYS,
  PqrsStatus
} from './constants/pqrs.constants'
import { FilePqrsInput, PqrsActor, PqrsFilters } from './interfaces/pqrs.interface'
import { PqrsRequest } from './model/pqrs-request.entity'
import { PqrsMessage } from './model/pqrs-message.entity'
import { AssignPqrsRequestDto, RatePqrsRequestDto, RespondPqrsRequestDto, WithdrawPqrsRequestDto } from './dto/request/pqrs-action-request.dto'
import { PqrsResponseDto } from './dto/response/pqrs-response.dto'
import { mapPqrsToDto } from './mapper/pqrs-response.mapper'

@Injectable()
export class PqrsService {
  constructor(
    @InjectRepository(PqrsRequest)
    private readonly pqrsRepository: Repository<PqrsRequest>,
    @InjectRepository(PqrsMessage)
    private readonly messageRepository: Repository<PqrsMessage>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly portalPatientService: PortalPatientService,
    private readonly sequenceService: SequenceService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async file(input: FilePqrsInput): Promise<PqrsResponseDto> {
    await this.portalPatientService.assertPatientExists(input.patientId, input.tenantId)
    if (input.facilityId) {
      const exists = await this.facilityRepository.exists({ where: { id: input.facilityId, tenantId: input.tenantId } })
      if (!exists) throw new BadRequestException('Facility not found')
    }

    const now = new Date()
    const saved = await this.auditService.audited(
      async manager => {
        const sequence = await this.sequenceService.next(manager, input.tenantId, 'pqrs', { prefix: PQRS_NUMBER_PREFIX }, now)
        const repository = manager.getRepository(PqrsRequest)
        return repository.save(
          repository.create({
            tenantId: input.tenantId,
            facilityId: input.facilityId ?? null,
            patientId: input.patientId,
            filedNumber: sequence.formatted,
            type: input.type,
            channel: input.channel,
            subject: input.subject,
            description: input.description,
            status: 'radicada',
            priority: input.priority ?? 'normal',
            dueDate: toIsoDate(addBusinessDays(now, PQRS_RESPONSE_BUSINESS_DAYS[input.type])),
            createdBy: input.createdBy
          })
        )
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'pqrs',
        resourceId: saved.id,
        tenantId: input.tenantId,
        afterSummary: { filedNumber: saved.filedNumber, type: saved.type, channel: saved.channel }
      })
    )
    await this.notify(
      saved,
      'PQRS radicada',
      `Tu ${saved.type} fue radicada con el número ${saved.filedNumber}. Fecha máxima de respuesta: ${saved.dueDate}.`
    )
    return mapPqrsToDto(saved, { internal: input.channel !== 'portal' })
  }

  async list(tenantId: string, filters: PqrsFilters = {}, internal = false): Promise<PqrsResponseDto[]> {
    const query = this.pqrsRepository.createQueryBuilder('pqrs').where('pqrs.tenant_id = :tenantId', { tenantId })
    if (filters.patientId) query.andWhere('pqrs.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.status) query.andWhere('pqrs.status = :status', { status: filters.status })
    if (filters.type) query.andWhere('pqrs.type = :type', { type: filters.type })
    if (filters.assignedTo) query.andWhere('pqrs.assigned_to = :assignedTo', { assignedTo: filters.assignedTo })
    if (filters.overdueOnly) {
      query.andWhere('pqrs.status IN (:...open)', { open: PQRS_OPEN_STATUSES }).andWhere('pqrs.due_date < CURRENT_DATE')
    }
    const items = await query.orderBy('pqrs.created_at', 'DESC').getMany()
    return items.map(item => mapPqrsToDto(item, { internal }))
  }

  async findById(id: string, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor, true)
    return mapPqrsToDto(pqrs, { internal: actor.authorType === 'staff' })
  }

  async addMessage(id: string, message: string, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, PQRS_CONVERSATION_STATUSES)

    await this.messageRepository.save(
      this.messageRepository.create({ tenantId: actor.tenantId, pqrsId: pqrs.id, authorUserId: actor.userId, authorType: actor.authorType, message })
    )
    if (actor.authorType === 'staff' && pqrs.status === 'radicada') {
      pqrs.status = 'en_tramite'
      await this.pqrsRepository.save(pqrs)
    }
    if (actor.authorType === 'staff') {
      await this.notify(pqrs, 'Nuevo mensaje en tu PQRS', `Hay un nuevo mensaje en la PQRS ${pqrs.filedNumber}.`)
    }
    return this.findById(id, actor)
  }

  async assign(id: string, dto: AssignPqrsRequestDto, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, PQRS_OPEN_STATUSES)
    const member = await this.membershipRepository.exists({ where: { userId: dto.assigneeUserId, tenantId: actor.tenantId, status: 'active' } })
    if (!member) throw new BadRequestException('Assignee is not an active member of the tenant')

    const before = pqrs.status
    pqrs.assignedTo = dto.assigneeUserId
    if (dto.priority) pqrs.priority = dto.priority
    pqrs.status = 'en_tramite'
    await this.auditService.audited(
      manager => manager.withRepository(this.pqrsRepository).save(pqrs),
      () => this.auditEntry(pqrs, before, { assignedTo: dto.assigneeUserId })
    )
    return this.findById(id, actor)
  }

  async respond(id: string, dto: RespondPqrsRequestDto, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, PQRS_OPEN_STATUSES)

    const before = pqrs.status
    pqrs.status = 'respondida'
    pqrs.response = dto.response
    pqrs.respondedAt = new Date()
    pqrs.respondedBy = actor.userId
    await this.auditService.audited(
      manager => manager.withRepository(this.pqrsRepository).save(pqrs),
      () => this.auditEntry(pqrs, before)
    )
    await this.notify(pqrs, 'Tu PQRS fue respondida', `La PQRS ${pqrs.filedNumber} tiene respuesta. Cuéntanos qué tan satisfecho quedaste.`, 'high')
    return this.findById(id, actor)
  }

  async close(id: string, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, ['respondida'])
    pqrs.status = 'cerrada'
    pqrs.closedAt = new Date()
    await this.auditService.audited(
      manager => manager.withRepository(this.pqrsRepository).save(pqrs),
      () => this.auditEntry(pqrs, 'respondida')
    )
    return this.findById(id, actor)
  }

  /** Calificación del paciente; cierra la PQRS si estaba respondida. */
  async rate(id: string, dto: RatePqrsRequestDto, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, ['respondida', 'cerrada'])
    if (pqrs.satisfactionRating !== null) throw new ConflictException('This PQRS has already been rated')

    const before = pqrs.status
    pqrs.satisfactionRating = dto.rating
    pqrs.satisfactionComment = dto.comment ?? null
    if (pqrs.status === 'respondida') {
      pqrs.status = 'cerrada'
      pqrs.closedAt = new Date()
    }
    await this.auditService.audited(
      manager => manager.withRepository(this.pqrsRepository).save(pqrs),
      () => this.auditEntry(pqrs, before, { satisfactionRating: dto.rating })
    )
    return this.findById(id, actor)
  }

  /** Desistimiento del paciente. */
  async withdraw(id: string, dto: WithdrawPqrsRequestDto, actor: PqrsActor): Promise<PqrsResponseDto> {
    const pqrs = await this.getOrFail(id, actor)
    this.assertStatus(pqrs, PQRS_OPEN_STATUSES)

    const before = pqrs.status
    if (dto.reason) {
      await this.messageRepository.save(
        this.messageRepository.create({
          tenantId: actor.tenantId,
          pqrsId: pqrs.id,
          authorUserId: actor.userId,
          authorType: actor.authorType,
          message: `Desistimiento: ${dto.reason}`
        })
      )
    }
    pqrs.status = 'anulada'
    pqrs.closedAt = new Date()
    await this.auditService.audited(
      manager => manager.withRepository(this.pqrsRepository).save(pqrs),
      () => this.auditEntry(pqrs, before)
    )
    return this.findById(id, actor)
  }

  private async getOrFail(id: string, actor: PqrsActor, withMessages = false): Promise<PqrsRequest> {
    const pqrs = await this.pqrsRepository.findOne({
      where: actor.patientId ? { id, tenantId: actor.tenantId, patientId: actor.patientId } : { id, tenantId: actor.tenantId },
      relations: withMessages ? { messages: true } : undefined
    })
    if (!pqrs) throw new NotFoundException('PQRS not found')
    return pqrs
  }

  private assertStatus(pqrs: PqrsRequest, allowed: PqrsStatus[]): void {
    if (!allowed.includes(pqrs.status)) throw new ConflictException(`PQRS in status ${pqrs.status} cannot perform this action`)
  }

  /** Registro de auditoría (para usarlo dentro de la transacción del cambio con auditService.audited). */
  private auditEntry(pqrs: PqrsRequest, before: PqrsStatus, extra: Record<string, unknown> = {}): AuditRecord {
    return {
      action: 'STATE_CHANGE',
      resourceType: 'pqrs',
      resourceId: pqrs.id,
      tenantId: pqrs.tenantId,
      beforeSummary: { status: before },
      afterSummary: { status: pqrs.status, ...extra }
    }
  }

  private async notify(pqrs: PqrsRequest, title: string, body: string, priority: 'normal' | 'high' = 'normal'): Promise<void> {
    await this.notificationService.notifyPatientSafely({
      tenantId: pqrs.tenantId,
      patientId: pqrs.patientId,
      type: 'pqrs',
      title,
      body,
      priority,
      link: `/portal/pqrs/${pqrs.id}`,
      resourceType: 'pqrs',
      resourceId: pqrs.id
    })
  }
}
