import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Brackets, IsNull, Repository } from 'typeorm'
import type { EntityManager } from 'typeorm'
import { AuditRecord, AuditService } from 'src/common/logging/audit/audit.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { FacilityAssignment } from 'src/iam/model/facility-assignment.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PatientDocument } from 'src/patient-document/model/patient-document.entity'
import {
  PROCEDURE_ADDENDUM_RESOURCE,
  PROCEDURE_AGENDA_STATUSES,
  PROCEDURE_CONSENT_STATUSES,
  PROCEDURE_RESOURCE,
  PROCEDURE_TRANSITIONS,
  ProcedureStatus
} from '../constants/procedure.constants'
import { ProcedureActor, ProcedureFilters } from '../interfaces/procedure.interface'
import { Procedure } from '../model/procedure.entity'
import { ProcedureAddendum } from '../model/procedure-addendum.entity'
import { CreateProcedureRequestDto } from '../dto/request/create-procedure-request.dto'
import { ScheduleProcedureRequestDto } from '../dto/request/schedule-procedure-request.dto'
import { RecordConsentRequestDto } from '../dto/request/record-consent-request.dto'
import {
  CompleteProcedureRequestDto,
  CreateProcedureAddendumRequestDto,
  ProcedureReasonRequestDto,
  StartProcedureRequestDto
} from '../dto/request/procedure-action-request.dto'
import { PortalProcedureResponseDto, ProcedureResponseDto } from '../dto/response/procedure-response.dto'
import { mapProcedureToDto, mapProcedureToPortalDto } from '../mapper/procedure-response.mapper'

@Injectable()
export class ProcedureService {
  constructor(
    @InjectRepository(Procedure)
    private readonly procedureRepository: Repository<Procedure>,
    @InjectRepository(ProcedureAddendum)
    private readonly addendumRepository: Repository<ProcedureAddendum>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(PatientDocument)
    private readonly documentRepository: Repository<PatientDocument>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    @InjectRepository(FacilityAssignment)
    private readonly facilityAssignmentRepository: Repository<FacilityAssignment>,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateProcedureRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const facilityId = this.assertFacility(actor.facilityId)
    const encounter = await this.encounterRepository.findOne({ where: { id: dto.encounterId, tenantId: actor.tenantId, facilityId } })
    if (!encounter) throw new NotFoundException('Encounter not found')
    if (encounter.patientId !== dto.patientId) throw new BadRequestException('Encounter does not belong to the patient')
    if (encounter.status !== 'open') throw new ConflictException('Procedures can only be requested from an open encounter')

    const saved = await this.auditService.audited(
      manager =>
        manager.withRepository(this.procedureRepository).save(
          this.procedureRepository.create({
            tenantId: actor.tenantId,
            facilityId,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            requestedBy: actor.userId,
            cupsCode: dto.cupsCode.trim(),
            name: dto.name.trim(),
            procedureType: dto.procedureType,
            laterality: dto.laterality ?? 'no_aplica',
            anatomicSite: dto.anatomicSite ?? null,
            priority: dto.priority ?? 'rutinaria',
            indication: dto.indication,
            diagnosisCode: dto.diagnosisCode?.toUpperCase() ?? null,
            diagnosisDescription: dto.diagnosisDescription ?? null,
            requiresConsent: dto.requiresConsent ?? true,
            status: 'solicitado',
            requestedAt: new Date()
          })
        ),
      saved => this.auditEntry('CREATE', saved, actor, null, { cupsCode: saved.cupsCode, procedureType: saved.procedureType, status: saved.status })
    )
    return mapProcedureToDto(saved)
  }

  async findAll(actor: ProcedureActor, filters: ProcedureFilters = {}): Promise<ProcedureResponseDto[]> {
    const facilityId = this.assertFacility(actor.facilityId)
    const query = this.procedureRepository
      .createQueryBuilder('procedure')
      .where('procedure.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('procedure.facility_id = :facilityId', { facilityId })
    if (filters.patientId) query.andWhere('procedure.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.encounterId) query.andWhere('procedure.encounter_id = :encounterId', { encounterId: filters.encounterId })
    if (filters.status) query.andWhere('procedure.status = :status', { status: filters.status })
    if (filters.professionalId) {
      query.andWhere(
        new Brackets(qb => qb.where('procedure.responsible_professional_id = :professionalId').orWhere('procedure.performed_by = :professionalId')),
        { professionalId: filters.professionalId }
      )
    }
    const from = filters.from ? this.parseDate(filters.from, 'from') : null
    const to = filters.to ? this.parseDate(filters.to, 'to') : null
    if (from) query.andWhere('COALESCE(procedure.scheduled_at, procedure.requested_at) >= :from', { from })
    if (to) query.andWhere('COALESCE(procedure.scheduled_at, procedure.requested_at) <= :to', { to })

    const items = await query.orderBy('COALESCE(procedure.scheduled_at, procedure.requested_at)', 'DESC').getMany()
    await this.audit('READ', null, actor, null, { list: true, count: items.length, ...filters })
    return items.map(mapProcedureToDto)
  }

  /** Agenda del día de la sede (programados, en curso y realizados). */
  async agenda(actor: ProcedureActor, date?: string, professionalId?: string): Promise<ProcedureResponseDto[]> {
    const facilityId = this.assertFacility(actor.facilityId)
    const day = date ? this.parseDate(date, 'date') : new Date()
    const start = new Date(day)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)

    const query = this.procedureRepository
      .createQueryBuilder('procedure')
      .where('procedure.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('procedure.facility_id = :facilityId', { facilityId })
      .andWhere('procedure.status IN (:...statuses)', { statuses: PROCEDURE_AGENDA_STATUSES })
      .andWhere('procedure.scheduled_at >= :start AND procedure.scheduled_at < :end', { start, end })
    if (professionalId) query.andWhere('procedure.responsible_professional_id = :professionalId', { professionalId })
    const items = await query.orderBy('procedure.scheduled_at', 'ASC').getMany()
    await this.audit('READ', null, actor, null, { agenda: start.toISOString(), count: items.length })
    return items.map(mapProcedureToDto)
  }

  async findById(id: string, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor, true)
    await this.audit('READ', procedure, actor)
    return mapProcedureToDto(procedure)
  }

  async schedule(id: string, dto: ScheduleProcedureRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    const before = procedure.status
    this.assertTransition(procedure, 'programado')
    await this.assertProfessionalAssigned(dto.responsibleProfessionalId, actor.tenantId, procedure.facilityId)
    const scheduledAt = this.parseDate(dto.scheduledAt, 'scheduledAt')

    procedure.status = 'programado'
    procedure.scheduledAt = scheduledAt
    procedure.location = dto.location ?? procedure.location
    procedure.responsibleProfessionalId = dto.responsibleProfessionalId
    procedure.scheduledBy = actor.userId
    procedure.suspendedAt = null
    procedure.suspensionReason = null
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved => this.auditEntry('STATE_CHANGE', saved, actor, { status: before }, { status: saved.status, scheduledAt, location: saved.location })
    )
    await this.notificationService.notifyPatientSafely({
      tenantId: saved.tenantId,
      patientId: saved.patientId,
      type: 'procedure',
      title: before === 'programado' ? 'Procedimiento reprogramado' : 'Procedimiento programado',
      body: `Tu procedimiento "${saved.name}" quedó programado para el ${this.formatDate(scheduledAt)}${saved.location ? ` en ${saved.location}` : ''}.`,
      priority: 'high',
      resourceType: PROCEDURE_RESOURCE,
      resourceId: saved.id,
      data: { scheduledAt: scheduledAt.toISOString() }
    })
    return this.findByIdSilently(saved.id, actor)
  }

  async recordConsent(id: string, dto: RecordConsentRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    if (!PROCEDURE_CONSENT_STATUSES.includes(procedure.status)) {
      throw new ConflictException(`Consent cannot be recorded for a procedure in status ${procedure.status}`)
    }
    if (dto.documentId) {
      const document = await this.documentRepository.findOne({
        where: { id: dto.documentId, tenantId: actor.tenantId, patientId: procedure.patientId, deletedAt: IsNull() }
      })
      if (!document) throw new BadRequestException('Consent document not found for this patient')
    }
    const before = { signed: procedure.consentSigned, documentId: procedure.consentDocumentId }
    procedure.consentSigned = dto.signed
    procedure.consentSignedBy = dto.signedBy
    procedure.consentSignerRelationship = dto.signerRelationship ?? null
    procedure.consentSignedAt = this.parseDate(dto.signedAt, 'signedAt')
    procedure.consentDocumentId = dto.documentId ?? null
    procedure.consentRecordedBy = actor.userId
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved => this.auditEntry('UPDATE', saved, actor, before, { consentSigned: saved.consentSigned, documentId: saved.consentDocumentId })
    )
    return this.findByIdSilently(saved.id, actor)
  }

  async start(id: string, dto: StartProcedureRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    this.assertTransition(procedure, 'en_curso')
    if (procedure.requiresConsent && !procedure.consentSigned) {
      throw new ConflictException('Signed informed consent is required before starting this procedure')
    }
    const performedBy = dto.performedBy ?? procedure.responsibleProfessionalId ?? actor.userId
    await this.assertProfessionalAssigned(performedBy, actor.tenantId, procedure.facilityId)

    procedure.status = 'en_curso'
    procedure.startedAt = dto.startedAt ? this.parseDate(dto.startedAt, 'startedAt') : new Date()
    procedure.performedBy = performedBy
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved => this.auditEntry('STATE_CHANGE', saved, actor, { status: 'programado' }, { status: saved.status, performedBy })
    )
    return this.findByIdSilently(saved.id, actor)
  }

  async complete(id: string, dto: CompleteProcedureRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    this.assertTransition(procedure, 'realizado')
    const endedAt = dto.endedAt ? this.parseDate(dto.endedAt, 'endedAt') : new Date()
    if (procedure.startedAt && endedAt < procedure.startedAt) throw new BadRequestException('endedAt must be after startedAt')

    procedure.status = 'realizado'
    procedure.endedAt = endedAt
    procedure.assistants = dto.assistants ?? null
    procedure.anesthesiaType = dto.anesthesiaType
    procedure.technique = dto.technique
    procedure.findings = dto.findings
    procedure.complications = dto.complications ?? null
    procedure.pathologySamplesSent = dto.pathologySamplesSent
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved =>
        this.auditEntry(
          'STATE_CHANGE',
          saved,
          actor,
          { status: 'en_curso' },
          { status: saved.status, pathologySamplesSent: dto.pathologySamplesSent }
        )
    )
    return this.findByIdSilently(saved.id, actor)
  }

  async suspend(id: string, dto: ProcedureReasonRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    const before = procedure.status
    this.assertTransition(procedure, 'suspendido')
    procedure.status = 'suspendido'
    procedure.suspendedAt = new Date()
    procedure.suspensionReason = dto.reason
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved => this.auditEntry('STATE_CHANGE', saved, actor, { status: before }, { status: saved.status, reason: dto.reason })
    )
    return this.findByIdSilently(saved.id, actor)
  }

  async cancel(id: string, dto: ProcedureReasonRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    const before = procedure.status
    this.assertTransition(procedure, 'cancelado')
    procedure.status = 'cancelado'
    procedure.cancelledAt = new Date()
    procedure.cancelledBy = actor.userId
    procedure.cancelReason = dto.reason
    const saved = await this.auditService.audited(
      manager => this.saveGuarded(manager, procedure),
      saved => this.auditEntry('STATE_CHANGE', saved, actor, { status: before }, { status: saved.status, reason: dto.reason })
    )
    return this.findByIdSilently(saved.id, actor)
  }

  /** El informe realizado es inmutable: las correcciones van como adenda. */
  async addAddendum(id: string, dto: CreateProcedureAddendumRequestDto, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    const procedure = await this.getOrFail(id, actor)
    if (procedure.status !== 'realizado') throw new ConflictException('Addenda can only be added to a performed procedure')
    await this.auditService.audited(
      manager =>
        manager
          .withRepository(this.addendumRepository)
          .save(
            this.addendumRepository.create({ tenantId: actor.tenantId, procedureId: procedure.id, authorId: actor.userId, content: dto.content })
          ),
      addendum => ({
        action: 'CREATE',
        resourceType: PROCEDURE_ADDENDUM_RESOURCE,
        resourceId: addendum.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: procedure.facilityId,
        afterSummary: { procedureId: procedure.id }
      })
    )
    return this.findByIdSilently(procedure.id, actor)
  }

  /** Procedimientos del propio paciente para el portal. */
  async listForPatient(tenantId: string, patientId: string, userId: string): Promise<PortalProcedureResponseDto[]> {
    const items = await this.procedureRepository.find({
      where: { tenantId, patientId },
      relations: { addenda: true },
      order: { requestedAt: 'DESC' }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: PROCEDURE_RESOURCE,
      actorUserId: userId,
      tenantId,
      afterSummary: { portal: true, patientId, count: items.length }
    })
    return items.map(mapProcedureToPortalDto)
  }

  private async findByIdSilently(id: string, actor: ProcedureActor): Promise<ProcedureResponseDto> {
    return mapProcedureToDto(await this.getOrFail(id, actor, true))
  }

  /**
   * Guarda los cambios de un procedimiento solo si nadie lo modificó desde que se leyó (misma `version`).
   * Dos transiciones simultáneas (p. ej. completar y cancelar) ya no se pisan: la segunda recibe 409.
   */
  private async saveGuarded(manager: EntityManager, procedure: Procedure): Promise<Procedure> {
    const metadata = manager.connection.getMetadata(Procedure)
    const values: Record<string, unknown> = {}
    for (const column of metadata.columns) {
      if (column.isPrimary || column.isCreateDate || column.isUpdateDate || column.propertyName === 'version') continue
      // Valor plano por nombre de propiedad (las FK como responsibleProfessionalId están fusionadas con su @ManyToOne).
      const value = (procedure as unknown as Record<string, unknown>)[column.propertyName]
      if (value === undefined || (value !== null && typeof value === 'object' && !(value instanceof Date))) continue
      values[column.propertyName] = value
    }
    const result = await manager
      .createQueryBuilder()
      .update(Procedure)
      .set({ ...values, version: () => 'version + 1' })
      .where('id = :id AND tenant_id = :tenantId AND version = :version', {
        id: procedure.id,
        tenantId: procedure.tenantId,
        version: procedure.version
      })
      .execute()
    if (result.affected !== 1) throw new ConflictException('Procedure was modified concurrently; reload and retry')
    return manager.getRepository(Procedure).findOneOrFail({ where: { id: procedure.id, tenantId: procedure.tenantId } })
  }

  private async getOrFail(id: string, actor: ProcedureActor, withAddenda = false): Promise<Procedure> {
    const facilityId = this.assertFacility(actor.facilityId)
    const procedure = await this.procedureRepository.findOne({
      where: { id, tenantId: actor.tenantId, facilityId },
      relations: withAddenda ? { addenda: true } : undefined
    })
    if (!procedure) throw new NotFoundException('Procedure not found')
    return procedure
  }

  private assertTransition(procedure: Procedure, next: ProcedureStatus): void {
    if (!PROCEDURE_TRANSITIONS[procedure.status].includes(next)) {
      throw new ConflictException(`Invalid procedure transition from ${procedure.status} to ${next}`)
    }
  }

  private async assertProfessionalAssigned(userId: string, tenantId: string, facilityId: string): Promise<void> {
    const membership = await this.membershipRepository.findOne({ where: { userId, tenantId, status: 'active' } })
    if (!membership) throw new BadRequestException('Professional is not an active member of the tenant')
    const assignment = await this.facilityAssignmentRepository.findOne({ where: { membershipId: membership.id, facilityId, status: 'active' } })
    if (!assignment) throw new BadRequestException('Professional is not assigned to the facility')
  }

  private assertFacility(facilityId: string | null | undefined): string {
    if (!facilityId) throw new ForbiddenException('An active facility context is required')
    return facilityId
  }

  private parseDate(value: string, field: string): Date {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`${field} must be a valid date`)
    return date
  }

  private formatDate(date: Date): string {
    return date.toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' })
  }

  private async audit(
    action: 'CREATE' | 'READ' | 'UPDATE' | 'STATE_CHANGE',
    procedure: Procedure | null,
    actor: ProcedureActor,
    beforeSummary: Record<string, unknown> | null = null,
    afterSummary: Record<string, unknown> | null = null
  ): Promise<void> {
    await this.auditService.record(this.auditEntry(action, procedure, actor, beforeSummary, afterSummary))
  }

  /** Registro de auditoría (para usarlo dentro de la transacción del cambio con auditService.audited). */
  private auditEntry(
    action: 'CREATE' | 'READ' | 'UPDATE' | 'STATE_CHANGE',
    procedure: Procedure | null,
    actor: ProcedureActor,
    beforeSummary: Record<string, unknown> | null = null,
    afterSummary: Record<string, unknown> | null = null
  ): AuditRecord {
    return {
      action,
      resourceType: PROCEDURE_RESOURCE,
      resourceId: procedure?.id ?? null,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: procedure?.facilityId ?? actor.facilityId,
      beforeSummary,
      afterSummary
    }
  }
}
