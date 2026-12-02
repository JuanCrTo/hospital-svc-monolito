import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Between, DataSource, FindOptionsWhere, In, LessThanOrEqual, MoreThanOrEqual, QueryFailedError, Repository } from 'typeorm'
import type { EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Admission } from 'src/hospitalization/model/admission.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import {
  EMERGENCY_OPEN_STATUSES,
  EMERGENCY_TRANSITIONS,
  EMERGENCY_TRIAGE_STATUSES,
  EMERGENCY_VISIT_RESOURCE,
  EmergencyDisposition,
  EmergencyVisitStatus,
  PRE_ATTENTION_DISPOSITIONS,
  TRIAGE_LEVELS
} from '../constants/emergency.constants'
import { CreateEmergencyVisitRequestDto } from '../dto/request/create-emergency-visit-request.dto'
import { CreateTriageRequestDto } from '../dto/request/create-triage-request.dto'
import { CancelVisitRequestDto, DispositionRequestDto, StartAttentionRequestDto } from '../dto/request/emergency-action-request.dto'
import { EmergencyMetricsQueryRequestDto, EmergencyVisitQueryRequestDto } from '../dto/request/emergency-query-request.dto'
import {
  EmergencyBoardItemResponseDto,
  EmergencyMetricsResponseDto,
  EmergencyVisitResponseDto,
  TriageResponseDto
} from '../dto/response/emergency-response.dto'
import { EmergencyScope } from '../interfaces/emergency.interface'
import { mapBoardItemToDto, mapTriageToDto, mapVisitToDto, triageLabel, triageTargetMinutes } from '../mapper/emergency-response.mapper'
import { EmergencyTriage } from '../model/emergency-triage.entity'
import { EmergencyVisit } from '../model/emergency-visit.entity'

const MINUTE_MS = 60_000
const UNIQUE_VIOLATION = '23505'
const DISPOSITION_LABELS: Record<EmergencyDisposition, string> = {
  alta: 'alta',
  hospitalizacion: 'hospitalización',
  remision: 'remisión',
  observacion: 'observación',
  salida_voluntaria: 'salida voluntaria',
  fuga: 'fuga',
  fallecimiento: 'fallecimiento'
}

/** Servicio de urgencias: ingreso, triage (Res. 5596/2015), atención y egreso. */
@Injectable()
export class EmergencyCareService {
  constructor(
    @InjectRepository(EmergencyVisit) private readonly visitRepository: Repository<EmergencyVisit>,
    @InjectRepository(EmergencyTriage) private readonly triageRepository: Repository<EmergencyTriage>,
    @InjectRepository(Encounter) private readonly encounterRepository: Repository<Encounter>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly portalPatientService: PortalPatientService,
    private readonly notificationService: NotificationService
  ) {}

  /** Exige sede activa en el contexto. */
  scope(tenantId: string, facilityId: string | null, userId: string): EmergencyScope {
    if (!facilityId) throw new ForbiddenException('An active facility context is required')
    return { tenantId, facilityId, userId }
  }

  async register(dto: CreateEmergencyVisitRequestDto, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    await this.portalPatientService.assertPatientExists(dto.patientId, scope.tenantId)
    const arrivalAt = this.parseTime(dto.arrivalAt, 'arrivalAt')
    const open = await this.visitRepository.exists({
      where: { tenantId: scope.tenantId, facilityId: scope.facilityId, patientId: dto.patientId, status: In(EMERGENCY_OPEN_STATUSES) }
    })
    if (open) throw new ConflictException('Patient already has an open emergency visit in this facility')
    let saved: EmergencyVisit
    try {
      saved = await this.dataSource.transaction(async manager => {
        const created = await manager.withRepository(this.visitRepository).save(
          this.visitRepository.create({
            tenantId: scope.tenantId,
            facilityId: scope.facilityId,
            patientId: dto.patientId,
            status: 'en_espera_triage',
            arrivalAt,
            arrivalMode: dto.arrivalMode,
            chiefComplaint: dto.chiefComplaint.trim(),
            companionName: dto.companionName?.trim() || null,
            companionRelationship: dto.companionRelationship?.trim() || null,
            companionPhone: dto.companionPhone?.trim() || null,
            createdBy: scope.userId
          })
        )
        await this.audit(
          'CREATE',
          created,
          scope,
          null,
          { status: created.status, arrivalMode: created.arrivalMode, patientId: created.patientId },
          manager
        )
        return created
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) throw new ConflictException('Patient already has an open emergency visit in this facility')
      throw error
    }
    return mapVisitToDto(saved)
  }

  async list(scope: EmergencyScope, query: EmergencyVisitQueryRequestDto): Promise<EmergencyVisitResponseDto[]> {
    const where: FindOptionsWhere<EmergencyVisit> = { tenantId: scope.tenantId, facilityId: scope.facilityId }
    if (query.status) where.status = query.status
    if (query.patientId) where.patientId = query.patientId
    const from = query.from ? new Date(query.from) : null
    const to = query.to ? new Date(query.to) : null
    if (from && to) where.arrivalAt = Between(from, to)
    else if (from) where.arrivalAt = MoreThanOrEqual(from)
    else if (to) where.arrivalAt = LessThanOrEqual(to)
    const visits = await this.visitRepository.find({ where, order: { arrivalAt: 'DESC' }, take: 500 })
    return visits.map(visit => mapVisitToDto(visit))
  }

  async findById(id: string, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    const visit = await this.getVisit(id, scope)
    const triages = await this.triageRepository.find({ where: { visitId: id, tenantId: scope.tenantId }, order: { classifiedAt: 'ASC' } })
    await this.audit('READ', visit, scope, null, null)
    return mapVisitToDto(visit, triages)
  }

  async listTriages(id: string, scope: EmergencyScope): Promise<TriageResponseDto[]> {
    await this.getVisit(id, scope)
    const triages = await this.triageRepository.find({ where: { visitId: id, tenantId: scope.tenantId }, order: { classifiedAt: 'ASC' } })
    return triages.map(mapTriageToDto)
  }

  /** Triage o re-triage: agrega al historial y actualiza el nivel vigente. */
  async triage(id: string, dto: CreateTriageRequestDto, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    if (dto.systolic !== undefined && dto.diastolic !== undefined && dto.diastolic >= dto.systolic) {
      throw new BadRequestException('Diastolic pressure must be lower than systolic pressure')
    }
    const classifiedAt = this.parseTime(dto.classifiedAt, 'classifiedAt')
    const result = await this.dataSource.transaction(async manager => {
      const visitRepository = manager.getRepository(EmergencyVisit)
      const visit = await visitRepository.findOne({
        where: { id, tenantId: scope.tenantId, facilityId: scope.facilityId },
        lock: { mode: 'pessimistic_write' }
      })
      if (!visit) throw new NotFoundException('Emergency visit not found')
      if (!EMERGENCY_TRIAGE_STATUSES.includes(visit.status)) throw new ConflictException(`Cannot triage a visit in status ${visit.status}`)
      if (classifiedAt < visit.arrivalAt) throw new BadRequestException('classifiedAt cannot be before arrivalAt')
      if (visit.lastTriagedAt && classifiedAt < visit.lastTriagedAt)
        throw new BadRequestException('classifiedAt cannot be before the previous triage')
      const before = { status: visit.status, triageLevel: visit.triageLevel }
      const triage = await manager.getRepository(EmergencyTriage).save(
        manager.getRepository(EmergencyTriage).create({
          tenantId: scope.tenantId,
          visitId: visit.id,
          level: dto.level,
          systolic: dto.systolic ?? null,
          diastolic: dto.diastolic ?? null,
          heartRate: dto.heartRate ?? null,
          respiratoryRate: dto.respiratoryRate ?? null,
          temperature: dto.temperature ?? null,
          oxygenSaturation: dto.oxygenSaturation ?? null,
          glasgow: dto.glasgow ?? null,
          painScore: dto.painScore ?? null,
          notes: dto.notes?.trim() || null,
          classifiedBy: scope.userId,
          classifiedAt
        })
      )
      visit.triageLevel = dto.level
      visit.firstTriagedAt = visit.firstTriagedAt ?? classifiedAt
      visit.lastTriagedAt = classifiedAt
      if (visit.status === 'en_espera_triage') visit.status = 'en_espera_atencion'
      const saved = await visitRepository.save(visit)
      await this.audit(
        before.triageLevel === null ? 'STATE_CHANGE' : 'UPDATE',
        saved,
        scope,
        before,
        { status: saved.status, triageLevel: triage.level, triageId: triage.id, retriage: before.triageLevel !== null },
        manager
      )
      return { visit: saved, triage, before }
    })
    return mapVisitToDto(result.visit)
  }

  async startAttention(id: string, dto: StartAttentionRequestDto, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    const startedAt = this.parseTime(dto.startedAt, 'startedAt')
    const visit = await this.getVisit(id, scope)
    this.assertTransition(visit.status, 'en_atencion')
    if (visit.status !== 'en_espera_atencion') throw new ConflictException('Attention can only start from en_espera_atencion')
    if (visit.lastTriagedAt && startedAt < visit.lastTriagedAt) throw new BadRequestException('startedAt cannot be before the last triage')
    if (dto.encounterId) await this.assertEncounter(dto.encounterId, visit, scope)
    const waitMinutes = Math.max(0, Math.round((startedAt.getTime() - visit.lastTriagedAt!.getTime()) / MINUTE_MS))
    const level = visit.triageLevel!
    const changes: Partial<EmergencyVisit> = {
      status: 'en_atencion',
      attentionStartedAt: startedAt,
      attendingUserId: scope.userId,
      attentionTriageLevel: level,
      attentionWaitMinutes: waitMinutes,
      attentionWithinTarget: waitMinutes <= triageTargetMinutes(level),
      encounterId: dto.encounterId ?? visit.encounterId
    }
    const updated = await this.transition(visit, ['en_espera_atencion'], changes, (next, manager) =>
      this.audit(
        'STATE_CHANGE',
        next,
        scope,
        { status: visit.status },
        { status: next.status, encounterId: next.encounterId, waitMinutes, withinTarget: next.attentionWithinTarget },
        manager
      )
    )
    return mapVisitToDto(updated)
  }

  /** Disposición: observación (no egresa) o egreso definitivo. */
  async dispose(id: string, dto: DispositionRequestDto, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    const at = this.parseTime(dto.dispositionAt, 'dispositionAt')
    const visit = await this.getVisit(id, scope)
    if (at < visit.arrivalAt) throw new BadRequestException('dispositionAt cannot be before arrivalAt')
    const notes = dto.notes?.trim() || null
    let changes: Partial<EmergencyVisit>
    if (dto.disposition === 'observacion') {
      this.assertTransition(visit.status, 'en_observacion')
      changes = { status: 'en_observacion', observationStartedAt: at }
    } else {
      this.assertTransition(visit.status, 'egresado')
      if (visit.status === 'en_espera_atencion' && !PRE_ATTENTION_DISPOSITIONS.includes(dto.disposition)) {
        throw new ConflictException(`Disposition ${dto.disposition} requires medical attention to have started`)
      }
      if (dto.disposition === 'hospitalizacion' && !dto.admissionId) {
        throw new BadRequestException('admissionId is required when the disposition is hospitalizacion (admit the patient first)')
      }
      if (dto.disposition !== 'hospitalizacion' && dto.admissionId) throw new BadRequestException('admissionId only applies to hospitalizacion')
      changes = {
        status: 'egresado',
        disposition: dto.disposition,
        dispositionAt: at,
        dispositionNotes: notes,
        dispositionBy: scope.userId,
        admissionId: dto.admissionId ?? null
      }
    }
    const updated = await this.transition(visit, [visit.status], changes, async (next, manager) => {
      // Dentro de la misma transacción: la admisión debe ser real, activa y del mismo paciente y sede.
      if (next.admissionId) {
        const admission = await manager
          .getRepository(Admission)
          .findOne({ where: { id: next.admissionId, tenantId: scope.tenantId }, lock: { mode: 'pessimistic_read' } })
        if (!admission || admission.status !== 'active') throw new ConflictException('Admission not found or not active')
        if (admission.patientId !== next.patientId || admission.facilityId !== next.facilityId) {
          throw new ConflictException('Admission belongs to another patient or facility')
        }
      }
      await this.audit(
        'STATE_CHANGE',
        next,
        scope,
        { status: visit.status },
        { status: next.status, disposition: dto.disposition, admissionId: next.admissionId ?? null },
        manager
      )
    })
    if (updated.status === 'egresado' && dto.disposition !== 'fallecimiento' && dto.disposition !== 'fuga') {
      await this.notificationService.notifyPatientSafely({
        tenantId: scope.tenantId,
        patientId: updated.patientId,
        type: 'emergency',
        title: 'Egreso del servicio de urgencias',
        body: `Se registró su egreso de urgencias (${DISPOSITION_LABELS[dto.disposition]}). Siga las indicaciones entregadas por el equipo de salud.`,
        resourceType: EMERGENCY_VISIT_RESOURCE,
        resourceId: updated.id
      })
    }
    return mapVisitToDto(updated)
  }

  async cancel(id: string, dto: CancelVisitRequestDto, scope: EmergencyScope): Promise<EmergencyVisitResponseDto> {
    const visit = await this.getVisit(id, scope)
    this.assertTransition(visit.status, 'cancelado')
    const updated = await this.transition(visit, [visit.status], { status: 'cancelado', cancelReason: dto.reason.trim() }, (next, manager) =>
      this.audit('STATE_CHANGE', next, scope, { status: visit.status }, { status: next.status, reason: next.cancelReason }, manager)
    )
    return mapVisitToDto(updated)
  }

  /** Tablero: visitas abiertas por nivel (sin clasificar primero) y antigüedad. */
  async board(scope: EmergencyScope): Promise<EmergencyBoardItemResponseDto[]> {
    const visits = await this.visitRepository.find({
      where: { tenantId: scope.tenantId, facilityId: scope.facilityId, status: In(EMERGENCY_OPEN_STATUSES) }
    })
    const now = new Date()
    const items = visits.map(visit => mapBoardItemToDto(visit, now))
    // Sin triage al inicio (requieren clasificación), luego nivel ascendente, vencidos primero y mayor espera
    items.sort(
      (a, b) =>
        (a.triageLevel ?? 0) - (b.triageLevel ?? 0) ||
        Number(b.exceedsTarget) - Number(a.exceedsTarget) ||
        (b.minutesWaitingAttention ?? b.minutesSinceArrival) - (a.minutesWaitingAttention ?? a.minutesSinceArrival)
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'emergency_board',
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      facilityId: scope.facilityId,
      afterSummary: { openVisits: items.length, overdue: items.filter(item => item.exceedsTarget).length }
    })
    return items
  }

  async metrics(scope: EmergencyScope, query: EmergencyMetricsQueryRequestDto): Promise<EmergencyMetricsResponseDto> {
    const to = query.to ? new Date(query.to) : new Date()
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 24 * 60 * MINUTE_MS)
    if (from > to) throw new BadRequestException('from must be before to')
    const visits = await this.visitRepository.find({
      where: { tenantId: scope.tenantId, facilityId: scope.facilityId, arrivalAt: Between(from, to), status: In(this.metricStatuses()) }
    })
    const toTriage = visits.filter(v => v.firstTriagedAt).map(v => (v.firstTriagedAt!.getTime() - v.arrivalAt.getTime()) / MINUTE_MS)
    const attended = visits.filter(v => v.attentionWaitMinutes !== null && v.attentionTriageLevel !== null)
    const byLevel = TRIAGE_LEVELS.map(level => {
      const levelAttended = attended.filter(v => v.attentionTriageLevel === level)
      const within = levelAttended.filter(v => v.attentionWithinTarget).length
      return {
        level,
        levelLabel: triageLabel(level) as string,
        visits: visits.filter(v => v.triageLevel === level).length,
        attended: levelAttended.length,
        withinTarget: within,
        withinTargetPercent: this.percent(within, levelAttended.length)
      }
    })
    const within = attended.filter(v => v.attentionWithinTarget).length
    await this.auditService.record({
      action: 'READ',
      resourceType: 'emergency_metrics',
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      facilityId: scope.facilityId,
      afterSummary: { from: from.toISOString(), to: to.toISOString() }
    })
    return {
      from,
      to,
      totalVisits: visits.length,
      byLevel,
      untriaged: visits.filter(v => v.triageLevel === null).length,
      avgArrivalToTriageMinutes: this.average(toTriage),
      avgTriageToAttentionMinutes: this.average(attended.map(v => v.attentionWaitMinutes as number)),
      withinTargetPercent: this.percent(within, attended.length)
    }
  }

  private metricStatuses(): EmergencyVisitStatus[] {
    // Las visitas canceladas (errores de registro) no cuentan
    return [...EMERGENCY_OPEN_STATUSES, 'egresado']
  }

  private async getVisit(id: string, scope: EmergencyScope): Promise<EmergencyVisit> {
    const visit = await this.visitRepository.findOne({ where: { id, tenantId: scope.tenantId, facilityId: scope.facilityId } })
    if (!visit) throw new NotFoundException('Emergency visit not found')
    return visit
  }

  private assertTransition(from: EmergencyVisitStatus, to: EmergencyVisitStatus): void {
    if (!EMERGENCY_TRANSITIONS[from].includes(to)) throw new ConflictException(`Invalid transition from ${from} to ${to}`)
  }

  /** Actualización condicionada al estado leído para evitar carreras. */
  /** Cambio de estado optimista + auditoría en la misma transacción. */
  private async transition(
    visit: EmergencyVisit,
    expected: EmergencyVisitStatus[],
    changes: Partial<EmergencyVisit>,
    audit: (updated: EmergencyVisit, manager: EntityManager) => Promise<void>
  ): Promise<EmergencyVisit> {
    return this.dataSource.transaction(async manager => {
      const repository = manager.withRepository(this.visitRepository)
      const result = await repository.update({ id: visit.id, tenantId: visit.tenantId, status: In(expected) }, changes)
      if (!result.affected) throw new ConflictException('Emergency visit was modified concurrently, retry')
      const updated = await repository.findOneOrFail({ where: { id: visit.id, tenantId: visit.tenantId } })
      await audit(updated, manager)
      return updated
    })
  }

  private async assertEncounter(encounterId: string, visit: EmergencyVisit, scope: EmergencyScope): Promise<void> {
    const encounter = await this.encounterRepository.findOne({ where: { id: encounterId, tenantId: scope.tenantId } })
    if (!encounter) throw new NotFoundException('Encounter not found')
    if (encounter.patientId !== visit.patientId || encounter.facilityId !== visit.facilityId) {
      throw new BadRequestException('Encounter must belong to the same patient and facility')
    }
  }

  private parseTime(value: string | undefined, field: string): Date {
    const now = new Date()
    if (!value) return now
    const date = new Date(value)
    // Tolerancia de 5 minutos por desfase de relojes
    if (date.getTime() > now.getTime() + 5 * MINUTE_MS) throw new BadRequestException(`${field} cannot be in the future`)
    return date
  }

  private average(values: number[]): number | null {
    if (!values.length) return null
    return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
  }

  private percent(part: number, total: number): number | null {
    return total ? Math.round((part / total) * 1000) / 10 : null
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  }

  private async audit(
    action: 'CREATE' | 'READ' | 'UPDATE' | 'STATE_CHANGE',
    visit: EmergencyVisit,
    scope: EmergencyScope,
    beforeSummary: Record<string, unknown> | null,
    afterSummary: Record<string, unknown> | null,
    manager?: EntityManager
  ): Promise<void> {
    await this.auditService.record(
      {
        action,
        resourceType: EMERGENCY_VISIT_RESOURCE,
        resourceId: visit.id,
        actorUserId: scope.userId,
        tenantId: scope.tenantId,
        facilityId: scope.facilityId,
        beforeSummary,
        afterSummary
      },
      manager
    )
  }
}
