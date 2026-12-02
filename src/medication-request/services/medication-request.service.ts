import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { loadSensitiveEncounterIds } from 'src/clinical/confidentiality/clinical-confidentiality'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { NotificationService } from 'src/notification/notification.service'
import { Prescription } from 'src/pharmacy/model/prescription.entity'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { MEDICATION_REQUEST_DELIVERY_WINDOW, MEDICATION_REQUEST_RENEWAL_WINDOW } from 'src/hospital-parameters/constants/known-parameters.constants'
import { ParameterService } from 'src/hospital-parameters/services/parameter.service'
import { MedicationRequestStatus, MedicationRequestType } from '../constants/medication-request.constants'
import { CreateMedicationRequestRequestDto, MedicationRequestQueryRequestDto } from '../dto/request/medication-request.dto'
import {
  MedicationRequestResponseDto,
  MedicationRequestWindowsResponseDto,
  StaffMedicationRequestResponseDto
} from '../dto/response/medication-request-response.dto'
import { PatientMedicationRequest } from '../model/patient-medication-request.entity'

const DAY_MS = 86_400_000
const RESOURCE = 'patient_medication_request'

interface StaffActor {
  tenantId: string
  facilityId: string | null
  userId: string
}

const TYPE_LABEL: Record<MedicationRequestType, string> = { renewal: 'renovación', delivery: 'entrega' }
const DECISION_TEXT: Record<string, string> = {
  approved: 'fue aprobada',
  rejected: 'no fue aprobada',
  dispensed: 'fue entregada'
}

/**
 * Solicitudes de medicamentos desde el portal. La renovación la decide un médico (aprobarla no crea otra fórmula: el
 * médico prescribe por el flujo normal, con alergias y dosificación validadas); la entrega la gestiona farmacia, que
 * solo la marca como entregada cuando la fórmula ya se dispensó por el flujo de dispensación.
 */
@Injectable()
export class MedicationRequestService {
  constructor(
    @InjectRepository(PatientMedicationRequest)
    private readonly requestRepository: Repository<PatientMedicationRequest>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly notificationService: NotificationService,
    private readonly parameters: ParameterService
  ) {}

  // ── Portal ─────────────────────────────────────────────────────────────

  /** Ventanas vigentes del hospital (parámetros); el portal las usa para ofrecer solo las solicitudes que se aceptarían. */
  async windows(tenantId: string): Promise<MedicationRequestWindowsResponseDto> {
    const read = (p: typeof MEDICATION_REQUEST_DELIVERY_WINDOW) => this.parameters.resolveInt(tenantId, p.code, p.defaultValue, p)
    const [deliveryWindowDays, renewalWindowDays] = await Promise.all([
      read(MEDICATION_REQUEST_DELIVERY_WINDOW),
      read(MEDICATION_REQUEST_RENEWAL_WINDOW)
    ])
    return { deliveryWindowDays, renewalWindowDays }
  }

  async create(patient: PatientContext, dto: CreateMedicationRequestRequestDto): Promise<MedicationRequestResponseDto> {
    const windows = await this.windows(patient.tenantId)
    try {
      const id = await this.dataSource.transaction(async manager => {
        const prescription = await manager
          .getRepository(Prescription)
          .findOne({ where: { id: dto.prescriptionId, tenantId: patient.tenantId, patientId: patient.patientId } })
        // Una fórmula de una atención confidencial no se muestra en el portal: tampoco se puede pedir desde él.
        if (!prescription || (await loadSensitiveEncounterIds(manager, patient.tenantId, patient.patientId)).has(prescription.encounterId))
          throw new NotFoundException('Prescription not found')
        this.assertEligible(prescription, dto.type, windows)
        const open = await manager.getRepository(PatientMedicationRequest).count({
          where: [
            { prescriptionId: prescription.id, type: dto.type, status: 'pending' },
            ...(dto.type === 'delivery' ? [{ prescriptionId: prescription.id, type: dto.type, status: 'approved' as const }] : [])
          ]
        })
        if (open > 0) throw new ConflictException('There is already an open request for this prescription')
        const note = dto.note?.trim() || null
        const saved = await manager.getRepository(PatientMedicationRequest).save(
          manager.getRepository(PatientMedicationRequest).create({
            tenantId: patient.tenantId,
            facilityId: prescription.facilityId,
            patientId: patient.patientId,
            prescriptionId: prescription.id,
            type: dto.type,
            status: 'pending',
            patientNote: note,
            requestedBy: patient.userId
          })
        )
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: RESOURCE,
            resourceId: saved.id,
            tenantId: patient.tenantId,
            facilityId: prescription.facilityId,
            actorUserId: patient.userId,
            afterSummary: { type: dto.type, status: 'pending', prescriptionId: prescription.id, patientId: patient.patientId, via: 'portal' }
          },
          manager
        )
        return saved.id
      })
      return this.mapForPatient(await this.load(id))
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('There is already an open request for this prescription')
      throw error
    }
  }

  async listMine(patient: PatientContext, query: MedicationRequestQueryRequestDto): Promise<MedicationRequestResponseDto[]> {
    const rows = await this.baseQuery()
      .where('request.tenant_id = :tenantId', { tenantId: patient.tenantId })
      .andWhere('request.patient_id = :patientId', { patientId: patient.patientId })
      .andWhere(query.status ? 'request.status = :status' : '1=1', { status: query.status })
      .andWhere(query.type ? 'request.type = :type' : '1=1', { type: query.type })
      .orderBy('request.createdAt', 'DESC')
      .getMany()
      .then(async all => {
        const sensitive = await loadSensitiveEncounterIds(this.dataSource.manager, patient.tenantId, patient.patientId)
        return all.filter(row => !row.prescription || !sensitive.has(row.prescription.encounterId))
      })
    await this.auditService.record({
      action: 'READ',
      resourceType: RESOURCE,
      tenantId: patient.tenantId,
      actorUserId: patient.userId,
      afterSummary: { count: rows.length, patientId: patient.patientId, via: 'portal' }
    })
    return rows.map(row => this.mapForPatient(row))
  }

  async cancel(patient: PatientContext, id: string): Promise<MedicationRequestResponseDto> {
    await this.dataSource.transaction(async manager => {
      const request = await manager
        .getRepository(PatientMedicationRequest)
        .findOne({ where: { id, tenantId: patient.tenantId, patientId: patient.patientId }, lock: { mode: 'pessimistic_write' } })
      if (!request) throw new NotFoundException('Medication request not found')
      if (request.status !== 'pending') throw new ConflictException('Only pending requests can be cancelled')
      await this.transition(manager, request, 'cancelled', patient.userId, null, { via: 'portal' })
    })
    return this.mapForPatient(await this.load(id))
  }

  // ── Personal ───────────────────────────────────────────────────────────

  async listInbox(actor: StaffActor, query: MedicationRequestQueryRequestDto): Promise<StaffMedicationRequestResponseDto[]> {
    const qb = this.baseQuery()
      .innerJoinAndSelect('request.patient', 'patient')
      .where('request.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere(query.status ? 'request.status = :status' : '1=1', { status: query.status })
      .andWhere(query.type ? 'request.type = :type' : '1=1', { type: query.type })
      .orderBy('request.createdAt', 'ASC')
      .take(200)
    if (actor.facilityId) qb.andWhere('request.facility_id = :facilityId', { facilityId: actor.facilityId })
    const rows = await qb.getMany()
    await this.auditService.record({
      action: 'READ',
      resourceType: RESOURCE,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      actorUserId: actor.userId,
      afterSummary: { count: rows.length, status: query.status ?? null, type: query.type ?? null }
    })
    return rows.map(row => this.mapForStaff(row))
  }

  /** Decisión del personal. `expectedType` lo fija el endpoint (y con él el permiso exigido). */
  async resolve(
    actor: StaffActor,
    id: string,
    expectedType: MedicationRequestType,
    decision: Exclude<MedicationRequestStatus, 'pending' | 'cancelled'>,
    reason: string
  ): Promise<StaffMedicationRequestResponseDto> {
    const cleanReason = reason.trim()
    const resolved = await this.dataSource.transaction(async manager => {
      const where = { id, tenantId: actor.tenantId, ...(actor.facilityId ? { facilityId: actor.facilityId } : {}) }
      const request = await manager.getRepository(PatientMedicationRequest).findOne({ where, lock: { mode: 'pessimistic_write' } })
      if (!request) throw new NotFoundException('Medication request not found')
      if (request.type !== expectedType) throw new ConflictException(`This is not a ${expectedType} request`)
      const allowed = request.status === 'pending' || (request.type === 'delivery' && request.status === 'approved' && decision === 'dispensed')
      if (!allowed) throw new ConflictException(`Request is ${request.status} and cannot be ${decision}`)
      if (decision === 'dispensed') {
        const prescription = await manager.getRepository(Prescription).findOne({ where: { id: request.prescriptionId, tenantId: actor.tenantId } })
        if (prescription?.status !== 'dispensada') throw new ConflictException('Dispense the prescription before marking the request as delivered')
      }
      await this.transition(manager, request, decision, actor.userId, cleanReason, {})
      return request
    })
    await this.notificationService.notifyPatientSafely({
      tenantId: actor.tenantId,
      patientId: resolved.patientId,
      type: 'medication',
      priority: decision === 'rejected' ? 'high' : 'normal',
      title: `Tu solicitud de ${TYPE_LABEL[resolved.type]} ${DECISION_TEXT[decision]}`,
      body: cleanReason,
      link: '/portal/medications',
      resourceType: RESOURCE,
      resourceId: resolved.id,
      data: { type: resolved.type, status: decision, prescriptionId: resolved.prescriptionId }
    })
    const reloaded = await this.baseQuery().innerJoinAndSelect('request.patient', 'patient').where('request.id = :id', { id }).getOneOrFail()
    return this.mapForStaff(reloaded)
  }

  // ── Internos ───────────────────────────────────────────────────────────

  private assertEligible(prescription: Prescription, type: MedicationRequestType, windows: MedicationRequestWindowsResponseDto): void {
    const ageDays = (Date.now() - new Date(prescription.createdAt).getTime()) / DAY_MS
    if (type === 'delivery') {
      if (prescription.status !== 'activa') throw new ConflictException('Only active prescriptions can be requested for delivery')
      if (ageDays > windows.deliveryWindowDays)
        throw new ConflictException(`Prescription expired (${windows.deliveryWindowDays} days); request a renewal instead`)
      return
    }
    if (prescription.status === 'anulada') throw new ConflictException('Cancelled prescriptions cannot be renewed')
    if (ageDays > windows.renewalWindowDays)
      throw new ConflictException(`Prescription is older than ${windows.renewalWindowDays} days; book a new appointment`)
  }

  private async transition(
    manager: EntityManager,
    request: PatientMedicationRequest,
    status: MedicationRequestStatus,
    actorUserId: string,
    reason: string | null,
    extra: Record<string, unknown>
  ): Promise<void> {
    const before = request.status
    const resolvedAt = new Date()
    const result = await manager.update(
      PatientMedicationRequest,
      { id: request.id, status: before },
      { status, resolvedAt, resolvedBy: actorUserId, resolutionReason: reason }
    )
    if (!result.affected) throw new ConflictException('Request changed concurrently; reload and try again')
    await this.auditService.record(
      {
        action: 'STATE_CHANGE',
        resourceType: RESOURCE,
        resourceId: request.id,
        tenantId: request.tenantId,
        facilityId: request.facilityId,
        actorUserId,
        beforeSummary: { status: before },
        afterSummary: { status, type: request.type, reason, prescriptionId: request.prescriptionId, patientId: request.patientId, ...extra }
      },
      manager
    )
    Object.assign(request, { status, resolvedAt, resolvedBy: actorUserId, resolutionReason: reason })
  }

  private baseQuery() {
    return this.requestRepository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.prescription', 'prescription')
      .leftJoinAndSelect('prescription.lines', 'line')
      .leftJoinAndSelect('line.medication', 'medication')
  }

  private load(id: string): Promise<PatientMedicationRequest> {
    return this.baseQuery().where('request.id = :id', { id }).getOneOrFail()
  }

  private mapForPatient(row: PatientMedicationRequest): MedicationRequestResponseDto {
    return {
      id: row.id,
      prescriptionId: row.prescriptionId,
      facilityId: row.facilityId,
      type: row.type,
      status: row.status,
      patientNote: row.patientNote,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
      resolutionReason: row.resolutionReason,
      prescriptionDate: row.prescription?.createdAt ?? null,
      medications: (row.prescription?.lines ?? []).map(line => line.medication?.name).filter((name): name is string => !!name)
    }
  }

  private mapForStaff(row: PatientMedicationRequest): StaffMedicationRequestResponseDto {
    const p = row.patient
    return {
      ...this.mapForPatient(row),
      patientId: row.patientId,
      patientName: [p?.firstname, p?.lastname, p?.secondlastname].filter(Boolean).join(' '),
      patientIdentification: p?.identification ?? '',
      prescriptionStatus: row.prescription?.status ?? null,
      resolvedBy: row.resolvedBy
    }
  }
}
