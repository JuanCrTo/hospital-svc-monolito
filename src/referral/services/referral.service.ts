import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditRecord, AuditService } from 'src/common/logging/audit/audit.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Specialty } from 'src/directory/model/specialty.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { NotificationService } from 'src/notification/notification.service'
import {
  REFERRAL_COUNTER_REFERENCE_STATUSES,
  REFERRAL_NUMBER_PADDING,
  REFERRAL_NUMBER_PREFIX,
  REFERRAL_PORTAL_HIDDEN_STATUSES,
  REFERRAL_SEQUENCE_SCOPE,
  REFERRAL_TRANSITIONS,
  ReferralStatus
} from '../constants/referral.constants'
import { CreateReferralRequestDto, UpdateReferralRequestDto } from '../dto/request/create-referral-request.dto'
import {
  AcceptReferralRequestDto,
  CancelReferralRequestDto,
  CounterReferenceRequestDto,
  RejectReferralRequestDto
} from '../dto/request/referral-action-request.dto'
import { ReferralResponseDto } from '../dto/response/referral-response.dto'
import { ReferralActor, ReferralFilters } from '../interfaces/referral.interface'
import { mapReferralToDto } from '../mapper/referral-response.mapper'
import { ReferralCounterReference } from '../model/referral-counter-reference.entity'
import { Referral } from '../model/referral.entity'

// Mismo patrón UPSERT que SequenceService; SequenceScope no incluye 'referral'
const NEXT_REFERRAL_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

type DestinationFields = Pick<
  Referral,
  'type' | 'targetSpecialtyId' | 'targetFacilityId' | 'externalInstitutionName' | 'externalRepsCode' | 'externalCity'
>

@Injectable()
export class ReferralService {
  constructor(
    @InjectRepository(Referral)
    private readonly referralRepository: Repository<Referral>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(Specialty)
    private readonly specialtyRepository: Repository<Specialty>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateReferralRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    this.assertFacility(actor)
    const encounter = await this.encounterRepository.findOne({
      where: { id: dto.encounterId, tenantId: actor.tenantId, facilityId: actor.facilityId }
    })
    if (!encounter) throw new BadRequestException('Encounter not found in the active facility')

    const destination = this.normalizeDestination({
      type: dto.type,
      targetSpecialtyId: dto.targetSpecialtyId ?? null,
      targetFacilityId: dto.targetFacilityId ?? null,
      externalInstitutionName: dto.externalInstitutionName ?? null,
      externalRepsCode: dto.externalRepsCode ?? null,
      externalCity: dto.externalCity ?? null
    })
    await this.assertDestination(destination, actor)

    const now = new Date()
    const saved = await this.auditService.audited(
      async manager => {
        const number = await this.nextNumber(manager, actor.tenantId, now)
        const repository = manager.getRepository(Referral)
        return repository.save(
          repository.create({
            ...destination,
            tenantId: actor.tenantId,
            facilityId: actor.facilityId,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            number,
            priority: dto.priority ?? 'rutinaria',
            status: 'borrador',
            reason: dto.reason,
            clinicalSummary: dto.clinicalSummary,
            diagnosisCode: dto.diagnosisCode,
            diagnosisDescription: dto.diagnosisDescription ?? null,
            requestedService: dto.requestedService,
            referredBy: actor.userId,
            createdBy: actor.userId
          })
        )
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'referral',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { number: saved.number, type: saved.type, priority: saved.priority, status: saved.status }
      })
    )
    return this.findById(saved.id, actor, false)
  }

  async update(id: string, dto: UpdateReferralRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    if (referral.facilityId !== actor.facilityId) throw new ForbiddenException('Only the origin facility can edit the referral')
    if (referral.status !== 'borrador') throw new ConflictException(`Referral in status ${referral.status} cannot be edited`)

    const destination = this.normalizeDestination({
      type: dto.type ?? referral.type,
      targetSpecialtyId: dto.targetSpecialtyId !== undefined ? dto.targetSpecialtyId : referral.targetSpecialtyId,
      targetFacilityId: dto.targetFacilityId !== undefined ? dto.targetFacilityId : referral.targetFacilityId,
      externalInstitutionName: dto.externalInstitutionName !== undefined ? dto.externalInstitutionName : referral.externalInstitutionName,
      externalRepsCode: dto.externalRepsCode !== undefined ? dto.externalRepsCode : referral.externalRepsCode,
      externalCity: dto.externalCity !== undefined ? dto.externalCity : referral.externalCity
    })
    await this.assertDestination(destination, actor)

    Object.assign(referral, destination)
    if (dto.priority) referral.priority = dto.priority
    if (dto.reason) referral.reason = dto.reason
    if (dto.clinicalSummary) referral.clinicalSummary = dto.clinicalSummary
    if (dto.diagnosisCode) referral.diagnosisCode = dto.diagnosisCode
    if (dto.diagnosisDescription !== undefined) referral.diagnosisDescription = dto.diagnosisDescription
    if (dto.requestedService) referral.requestedService = dto.requestedService
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => ({
        action: 'UPDATE',
        resourceType: 'referral',
        resourceId: referral.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { fields: Object.keys(dto) }
      })
    )
    return this.findById(id, actor, false)
  }

  async list(filters: ReferralFilters, actor: ReferralActor): Promise<ReferralResponseDto[]> {
    this.assertFacility(actor)
    const query = this.referralRepository
      .createQueryBuilder('referral')
      .where('referral.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('(referral.facility_id = :facilityId OR referral.target_facility_id = :facilityId)', { facilityId: actor.facilityId })
    this.applyFilters(query, filters)
    const items = await query.orderBy('referral.created_at', 'DESC').getMany()

    await this.auditService.record({
      action: 'READ',
      resourceType: 'referral',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { filters: { ...filters }, count: items.length }
    })
    return items.map(item => mapReferralToDto(item, { internal: true }))
  }

  async findById(id: string, actor: ReferralActor, audit = true): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor, true)
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'referral',
        resourceId: referral.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId
      })
    }
    return mapReferralToDto(referral, { internal: true })
  }

  async send(id: string, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    if (referral.facilityId !== actor.facilityId) throw new ForbiddenException('Only the origin facility can send the referral')
    // Revalida el destino por si cambió el catálogo desde el borrador
    await this.assertDestination(this.normalizeDestination(referral), actor)
    const before = this.transition(referral, 'enviada')
    referral.sentAt = new Date()
    referral.referredBy = actor.userId
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor)
    )
    await this.notify(referral, 'Remisión enviada', `Tu remisión ${referral.number} para ${referral.requestedService} fue enviada al destino.`)
    return this.findById(id, actor, false)
  }

  async accept(id: string, dto: AcceptReferralRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    const before = this.transition(referral, 'aceptada')
    referral.acceptedAt = new Date()
    referral.decidedBy = actor.userId
    referral.decisionNotes = dto.notes ?? null
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor)
    )
    await this.notify(
      referral,
      'Remisión aceptada',
      `Tu remisión ${referral.number} fue aceptada. Pronto te contactarán para la atención de ${referral.requestedService}.`,
      'high'
    )
    return this.findById(id, actor, false)
  }

  async reject(id: string, dto: RejectReferralRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    const before = this.transition(referral, 'rechazada')
    referral.rejectedAt = new Date()
    referral.decidedBy = actor.userId
    referral.rejectionReason = dto.reason
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor, { rejectionReason: dto.reason })
    )
    await this.notify(
      referral,
      'Remisión no aceptada',
      `Tu remisión ${referral.number} no fue aceptada por el destino. Tu equipo tratante gestionará una alternativa.`,
      'high'
    )
    return this.findById(id, actor, false)
  }

  async attend(id: string, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    const before = this.transition(referral, 'atendida')
    referral.attendedAt = new Date()
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor)
    )
    return this.findById(id, actor, false)
  }

  /** Registra la contrarreferencia y cierra el ciclo. */
  async counterReference(id: string, dto: CounterReferenceRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor, true)
    if (referral.counterReference) throw new ConflictException('Referral already has a counter-reference')
    if (!REFERRAL_COUNTER_REFERENCE_STATUSES.includes(referral.status)) {
      throw new ConflictException(`Referral in status ${referral.status} cannot receive a counter-reference`)
    }

    const now = new Date()
    const respondedAt = dto.respondedAt ? new Date(dto.respondedAt) : now
    if (respondedAt.getTime() > now.getTime()) throw new BadRequestException('respondedAt cannot be in the future')

    const before = referral.status
    await this.dataSource.transaction(async manager => {
      const counterRepository = manager.getRepository(ReferralCounterReference)
      await counterRepository.save(
        counterRepository.create({
          tenantId: referral.tenantId,
          referralId: referral.id,
          findings: dto.findings,
          conduct: dto.conduct,
          recommendations: dto.recommendations ?? null,
          respondedAt,
          professionalName: dto.professionalName,
          professionalRegistration: dto.professionalRegistration ?? null,
          recordedBy: actor.userId
        })
      )
      if (referral.status === 'aceptada') referral.attendedAt = respondedAt
      referral.status = 'cerrada'
      referral.closedAt = now
      await manager.getRepository(Referral).update(
        { id: referral.id, tenantId: referral.tenantId },
        {
          status: referral.status,
          attendedAt: referral.attendedAt,
          closedAt: referral.closedAt
        }
      )
      await this.auditService.record(this.auditEntry(referral, before, actor, { counterReference: true }), manager)
    })

    await this.notify(
      referral,
      'Contrarreferencia disponible',
      `Ya está disponible la respuesta (contrarreferencia) de tu remisión ${referral.number}.`,
      'high'
    )
    return this.findById(id, actor, false)
  }

  async close(id: string, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    const before = this.transition(referral, 'cerrada')
    referral.closedAt = new Date()
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor)
    )
    return this.findById(id, actor, false)
  }

  async cancel(id: string, dto: CancelReferralRequestDto, actor: ReferralActor): Promise<ReferralResponseDto> {
    const referral = await this.getOrFail(id, actor)
    if (referral.facilityId !== actor.facilityId) throw new ForbiddenException('Only the origin facility can cancel the referral')
    const before = this.transition(referral, 'cancelada')
    referral.cancelledAt = new Date()
    referral.cancellationReason = dto.reason
    await this.auditService.audited(
      manager => manager.withRepository(this.referralRepository).save(referral),
      () => this.auditEntry(referral, before, actor, { cancellationReason: dto.reason })
    )
    if (before !== 'borrador') {
      await this.notify(referral, 'Remisión cancelada', `Tu remisión ${referral.number} fue cancelada.`)
    }
    return this.findById(id, actor, false)
  }

  // ── Portal del paciente (solo lectura, sin borradores) ─────────────────

  async listForPatient(tenantId: string, patientId: string, filters: ReferralFilters = {}): Promise<ReferralResponseDto[]> {
    const query = this.referralRepository
      .createQueryBuilder('referral')
      .where('referral.tenant_id = :tenantId', { tenantId })
      .andWhere('referral.patient_id = :patientId', { patientId })
      .andWhere('referral.status NOT IN (:...hidden)', { hidden: REFERRAL_PORTAL_HIDDEN_STATUSES })
    if (filters.status) query.andWhere('referral.status = :status', { status: filters.status })
    const items = await query.orderBy('referral.created_at', 'DESC').getMany()
    return items.map(item => mapReferralToDto(item))
  }

  async findForPatient(id: string, tenantId: string, patientId: string, userId: string): Promise<ReferralResponseDto> {
    const referral = await this.referralRepository.findOne({ where: { id, tenantId, patientId }, relations: { counterReference: true } })
    if (!referral || REFERRAL_PORTAL_HIDDEN_STATUSES.includes(referral.status)) throw new NotFoundException('Referral not found')
    await this.auditService.record({ action: 'READ', resourceType: 'referral', resourceId: referral.id, actorUserId: userId, tenantId })
    return mapReferralToDto(referral)
  }

  // ── Auxiliares ─────────────────────────────────────────────────────────

  private async nextNumber(manager: EntityManager, tenantId: string, now: Date): Promise<string> {
    const period = String(now.getUTCFullYear())
    const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_REFERRAL_NUMBER_SQL, [tenantId, REFERRAL_SEQUENCE_SCOPE, period])
    const value = Number(rows[0].last_value)
    return `${REFERRAL_NUMBER_PREFIX}-${period}-${String(value).padStart(REFERRAL_NUMBER_PADDING, '0')}`
  }

  private applyFilters(query: ReturnType<Repository<Referral>['createQueryBuilder']>, filters: ReferralFilters): void {
    if (filters.patientId) query.andWhere('referral.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.status) query.andWhere('referral.status = :status', { status: filters.status })
    if (filters.priority) query.andWhere('referral.priority = :priority', { priority: filters.priority })
    if (filters.type) query.andWhere('referral.type = :type', { type: filters.type })
    if (filters.from) query.andWhere('referral.created_at >= :from::date', { from: filters.from })
    if (filters.to) query.andWhere(`referral.created_at < (:to::date + INTERVAL '1 day')`, { to: filters.to })
  }

  /** Limpia los campos que no aplican al tipo y valida los obligatorios. */
  private normalizeDestination(input: DestinationFields): DestinationFields {
    if (input.type === 'interna') {
      if (!input.targetSpecialtyId && !input.targetFacilityId) {
        throw new BadRequestException('Internal referrals require targetSpecialtyId and/or targetFacilityId')
      }
      return { ...input, externalInstitutionName: null, externalRepsCode: null, externalCity: null }
    }
    if (!input.externalInstitutionName) throw new BadRequestException('External referrals require externalInstitutionName')
    return { ...input, targetSpecialtyId: null, targetFacilityId: null }
  }

  private async assertDestination(destination: DestinationFields, actor: ReferralActor): Promise<void> {
    if (destination.targetSpecialtyId) {
      const exists = await this.specialtyRepository.exists({ where: { id: destination.targetSpecialtyId, tenantId: actor.tenantId } })
      if (!exists) throw new BadRequestException('Target specialty not found')
    }
    if (destination.targetFacilityId) {
      const exists = await this.facilityRepository.exists({ where: { id: destination.targetFacilityId, tenantId: actor.tenantId } })
      if (!exists) throw new BadRequestException('Target facility not found')
    }
  }

  /** La remisión es visible para la sede de origen y la sede destino. */
  private async getOrFail(id: string, actor: ReferralActor, withCounterReference = false): Promise<Referral> {
    this.assertFacility(actor)
    const referral = await this.referralRepository.findOne({
      where: [
        { id, tenantId: actor.tenantId, facilityId: actor.facilityId },
        { id, tenantId: actor.tenantId, targetFacilityId: actor.facilityId }
      ],
      relations: withCounterReference ? { counterReference: true } : undefined
    })
    if (!referral) throw new NotFoundException('Referral not found')
    return referral
  }

  /** Aplica la transición si es válida; devuelve el estado anterior. */
  private transition(referral: Referral, next: ReferralStatus): ReferralStatus {
    const current = referral.status
    if (!REFERRAL_TRANSITIONS[current].includes(next)) {
      throw new ConflictException(`Invalid referral transition from ${current} to ${next}`)
    }
    referral.status = next
    return current
  }

  private assertFacility(actor: ReferralActor): void {
    if (!actor.facilityId) throw new ForbiddenException('An active facility context is required')
  }

  /** Registro de auditoría (para usarlo dentro de la transacción del cambio con auditService.audited). */
  private auditEntry(referral: Referral, before: ReferralStatus, actor: ReferralActor, extra: Record<string, unknown> = {}): AuditRecord {
    return {
      action: 'STATE_CHANGE',
      resourceType: 'referral',
      resourceId: referral.id,
      actorUserId: actor.userId,
      tenantId: referral.tenantId,
      facilityId: actor.facilityId,
      beforeSummary: { status: before },
      afterSummary: { status: referral.status, ...extra }
    }
  }

  private async notify(referral: Referral, title: string, body: string, priority: 'normal' | 'high' = 'normal'): Promise<void> {
    await this.notificationService.notifyPatientSafely({
      tenantId: referral.tenantId,
      patientId: referral.patientId,
      // No existe tipo 'referral' en NOTIFICATION_TYPES; se usa 'general'
      type: 'referral',
      title,
      body,
      priority,
      link: `/portal/health/referrals/${referral.id}`,
      resourceType: 'referral',
      resourceId: referral.id
    })
  }
}
