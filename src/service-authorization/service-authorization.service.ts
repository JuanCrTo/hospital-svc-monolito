import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, FindOptionsWhere, Repository } from 'typeorm'
import type { EntityManager } from 'typeorm'
import { AuditRecord, AuditService } from 'src/common/logging/audit/audit.service'
import { assertDifferentActor } from 'src/common/utils/separation-of-duties.util'
import { SequenceService } from 'src/common/sequence/sequence.service'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { AUTHORIZATION_NUMBER_PREFIX, AuthorizationStatus, PENDING_AUTHORIZATION_STATUSES } from './constants/service-authorization.constants'
import { AuthorizationFilters, CreateAuthorizationInput } from './interfaces/service-authorization.interface'
import { ServiceAuthorization } from './model/service-authorization.entity'
import {
  ApproveAuthorizationRequestDto,
  CancelAuthorizationRequestDto,
  RejectAuthorizationRequestDto
} from './dto/request/authorization-decision-request.dto'
import { ServiceAuthorizationResponseDto } from './dto/response/service-authorization-response.dto'
import { mapServiceAuthorizationToDto } from './mapper/service-authorization-response.mapper'

@Injectable()
export class ServiceAuthorizationService {
  constructor(
    @InjectRepository(ServiceAuthorization)
    private readonly authorizationRepository: Repository<ServiceAuthorization>,
    @InjectRepository(InsuranceCoverage)
    private readonly coverageRepository: Repository<InsuranceCoverage>,
    @InjectRepository(ClinicalOrder)
    private readonly orderRepository: Repository<ClinicalOrder>,
    private readonly portalPatientService: PortalPatientService,
    private readonly sequenceService: SequenceService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(input: CreateAuthorizationInput): Promise<ServiceAuthorizationResponseDto> {
    await this.portalPatientService.assertPatientExists(input.patientId, input.tenantId)
    await this.assertReferences(input)

    const saved = await this.auditService.audited(
      async manager => {
        const sequence = await this.sequenceService.next(manager, input.tenantId, 'authorization', { prefix: AUTHORIZATION_NUMBER_PREFIX })
        const repository = manager.getRepository(ServiceAuthorization)
        return repository.save(
          repository.create({
            tenantId: input.tenantId,
            requestNumber: sequence.formatted,
            patientId: input.patientId,
            insuranceCoverageId: input.insuranceCoverageId ?? null,
            orderId: input.orderId ?? null,
            serviceType: input.serviceType,
            serviceCode: input.serviceCode,
            serviceName: input.serviceName,
            quantity: input.quantity ?? 1,
            justification: input.justification,
            status: 'requested',
            channel: input.channel,
            requestedBy: input.requestedBy
          })
        )
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'service_authorization',
        resourceId: saved.id,
        tenantId: input.tenantId,
        afterSummary: { requestNumber: saved.requestNumber, serviceCode: saved.serviceCode, channel: saved.channel }
      })
    )
    if (input.channel === 'staff') {
      await this.notify(saved, 'Solicitud de autorización radicada', `Radicamos la solicitud ${saved.requestNumber} para ${saved.serviceName}.`)
    }
    return mapServiceAuthorizationToDto(saved)
  }

  async list(tenantId: string, filters: AuthorizationFilters = {}): Promise<ServiceAuthorizationResponseDto[]> {
    const where: FindOptionsWhere<ServiceAuthorization> = { tenantId }
    if (filters.patientId) where.patientId = filters.patientId
    if (filters.status) where.status = filters.status
    if (filters.serviceType) where.serviceType = filters.serviceType
    const items = await this.authorizationRepository.find({ where, order: { createdAt: 'DESC' } })
    return items.map(item => mapServiceAuthorizationToDto(item))
  }

  async findById(id: string, tenantId: string, patientId?: string): Promise<ServiceAuthorizationResponseDto> {
    return mapServiceAuthorizationToDto(await this.getOrFail(id, tenantId, patientId))
  }

  async startReview(id: string, tenantId: string, actorUserId: string): Promise<ServiceAuthorizationResponseDto> {
    const authorization = await this.getOrFail(id, tenantId)
    this.assertStatus(authorization, ['requested'])
    authorization.status = 'in_review'
    authorization.reviewedBy = actorUserId
    const saved = await this.auditService.audited(
      manager => this.saveIfStatus(manager, authorization, 'requested'),
      saved => this.auditEntry(saved, 'requested')
    )
    await this.notify(saved, 'Autorización en revisión', `Tu solicitud ${saved.requestNumber} está siendo revisada.`)
    return mapServiceAuthorizationToDto(saved)
  }

  async approve(id: string, dto: ApproveAuthorizationRequestDto, tenantId: string, actorUserId: string): Promise<ServiceAuthorizationResponseDto> {
    if (dto.validFrom > dto.validTo) throw new BadRequestException('validFrom must be before validTo')
    const authorization = await this.getOrFail(id, tenantId)
    const before = authorization.status
    this.assertStatus(authorization, PENDING_AUTHORIZATION_STATUSES)
    assertDifferentActor(authorization.requestedBy, actorUserId, 'whoever requested an authorization cannot decide it')

    authorization.status = 'approved'
    authorization.authorizationCode = dto.authorizationCode
    authorization.validFrom = dto.validFrom
    authorization.validTo = dto.validTo
    authorization.approvedQuantity = dto.approvedQuantity ?? authorization.quantity
    authorization.decisionNotes = dto.notes ?? null
    authorization.reviewedBy = actorUserId
    authorization.reviewedAt = new Date()
    const saved = await this.auditService.audited(
      manager => this.saveIfStatus(manager, authorization, before),
      saved => this.auditEntry(saved, before)
    )
    await this.notify(
      saved,
      'Autorización aprobada',
      `Tu solicitud ${saved.requestNumber} (${saved.serviceName}) fue aprobada con código ${saved.authorizationCode}. Vigente hasta ${saved.validTo}.`,
      'high'
    )
    return mapServiceAuthorizationToDto(saved)
  }

  async reject(id: string, dto: RejectAuthorizationRequestDto, tenantId: string, actorUserId: string): Promise<ServiceAuthorizationResponseDto> {
    const authorization = await this.getOrFail(id, tenantId)
    const before = authorization.status
    this.assertStatus(authorization, PENDING_AUTHORIZATION_STATUSES)
    assertDifferentActor(authorization.requestedBy, actorUserId, 'whoever requested an authorization cannot decide it')

    authorization.status = 'rejected'
    authorization.decisionNotes = dto.reason
    authorization.reviewedBy = actorUserId
    authorization.reviewedAt = new Date()
    const saved = await this.auditService.audited(
      manager => this.saveIfStatus(manager, authorization, before),
      saved => this.auditEntry(saved, before)
    )
    await this.notify(saved, 'Autorización no aprobada', `Tu solicitud ${saved.requestNumber} no fue aprobada. Motivo: ${dto.reason}`, 'high')
    return mapServiceAuthorizationToDto(saved)
  }

  async cancel(id: string, dto: CancelAuthorizationRequestDto, tenantId: string, patientId?: string): Promise<ServiceAuthorizationResponseDto> {
    const authorization = await this.getOrFail(id, tenantId, patientId)
    const before = authorization.status
    this.assertStatus(authorization, PENDING_AUTHORIZATION_STATUSES)

    authorization.status = 'cancelled'
    authorization.cancelledAt = new Date()
    authorization.cancelReason = dto.reason ?? null
    const saved = await this.auditService.audited(
      manager => this.saveIfStatus(manager, authorization, before),
      saved => this.auditEntry(saved, before)
    )
    return mapServiceAuthorizationToDto(saved)
  }

  /**
   * Transición condicional: escribe solo si el estado sigue siendo el leído. Dos decisiones simultáneas
   * (p. ej. aprobar y cancelar) ya no se pisan: la segunda recibe 409.
   */
  private async saveIfStatus(
    manager: EntityManager,
    authorization: ServiceAuthorization,
    expected: AuthorizationStatus
  ): Promise<ServiceAuthorization> {
    const result = await manager.getRepository(ServiceAuthorization).update(
      { id: authorization.id, tenantId: authorization.tenantId, status: expected },
      {
        status: authorization.status,
        reviewedBy: authorization.reviewedBy,
        reviewedAt: authorization.reviewedAt,
        authorizationCode: authorization.authorizationCode,
        validFrom: authorization.validFrom,
        validTo: authorization.validTo,
        approvedQuantity: authorization.approvedQuantity,
        decisionNotes: authorization.decisionNotes,
        cancelledAt: authorization.cancelledAt,
        cancelReason: authorization.cancelReason
      }
    )
    if (result.affected !== 1) throw new ConflictException('Authorization was modified concurrently; reload and retry')
    return manager.getRepository(ServiceAuthorization).findOneOrFail({ where: { id: authorization.id } })
  }

  private assertStatus(authorization: ServiceAuthorization, allowed: AuthorizationStatus[]): void {
    if (!allowed.includes(authorization.status)) {
      throw new ConflictException(`Authorization in status ${authorization.status} cannot perform this action`)
    }
  }

  private async assertReferences(input: CreateAuthorizationInput): Promise<void> {
    if (input.insuranceCoverageId) {
      const coverage = await this.coverageRepository.findOne({
        where: { id: input.insuranceCoverageId, tenantId: input.tenantId, patientId: input.patientId }
      })
      if (!coverage) throw new BadRequestException('Insurance coverage does not belong to the patient')
      if (!coverage.isActive) throw new BadRequestException('Insurance coverage is not active')
    }
    if (input.orderId) {
      const exists = await this.orderRepository.exists({ where: { id: input.orderId, tenantId: input.tenantId, patientId: input.patientId } })
      if (!exists) throw new BadRequestException('Clinical order does not belong to the patient')
    }
  }

  private async getOrFail(id: string, tenantId: string, patientId?: string): Promise<ServiceAuthorization> {
    const authorization = await this.authorizationRepository.findOne({ where: patientId ? { id, tenantId, patientId } : { id, tenantId } })
    if (!authorization) throw new NotFoundException('Authorization not found')
    return authorization
  }

  /** Registro de auditoría (para usarlo dentro de la transacción del cambio con auditService.audited). */
  private auditEntry(authorization: ServiceAuthorization, before: AuthorizationStatus): AuditRecord {
    return {
      action: 'STATE_CHANGE',
      resourceType: 'service_authorization',
      resourceId: authorization.id,
      tenantId: authorization.tenantId,
      beforeSummary: { status: before },
      afterSummary: { status: authorization.status }
    }
  }

  private async notify(authorization: ServiceAuthorization, title: string, body: string, priority: 'normal' | 'high' = 'normal'): Promise<void> {
    await this.notificationService.notifyPatientSafely({
      tenantId: authorization.tenantId,
      patientId: authorization.patientId,
      type: 'authorization',
      title,
      body,
      priority,
      link: `/portal/authorizations/${authorization.id}`,
      resourceType: 'service_authorization',
      resourceId: authorization.id
    })
  }
}
