import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, IsNull, QueryFailedError, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Bed } from './model/bed.entity'
import { Admission } from './model/admission.entity'
import { BedAssignment } from './model/bed-assignment.entity'
import { CreateBedRequestDto } from './dto/request/create-bed-request.dto'
import { TransferBedRequestDto } from './dto/request/transfer-bed-request.dto'
import { CreateNursingNoteRequestDto } from './dto/request/create-nursing-note-request.dto'
import { NursingNote } from './model/nursing-note.entity'
import { NursingNoteAmendment } from './model/nursing-note-amendment.entity'
import { CreateNursingNoteAmendmentRequestDto } from './dto/request/create-nursing-note-amendment-request.dto'
import { AdmitPatientRequestDto } from './dto/request/admit-patient-request.dto'
import { BedResponseDto, AdmissionResponseDto, AdmissionCensusResponseDto, BedStatusHistoryResponseDto } from './dto/response/hospitalization-response.dto'
import { UpdateBedStatusRequestDto } from './dto/request/update-bed-status-request.dto'
import { BED_MANUAL_TRANSITIONS, BED_OCCUPIED_STATUSES, BedIsolationType } from './constants/bed.constants'

const UNIQUE_VIOLATION = '23505'

@Injectable()
export class HospitalizationService {
  constructor(
    @InjectRepository(Bed) private readonly beds: Repository<Bed>,
    @InjectRepository(Admission) private readonly admissions: Repository<Admission>,
    @InjectRepository(BedAssignment) private readonly assignments: Repository<BedAssignment>,
    @InjectRepository(Encounter) private readonly encounters: Repository<Encounter>,
    @InjectRepository(NursingNote) private readonly notes: Repository<NursingNote>,
    @InjectRepository(NursingNoteAmendment) private readonly amendments: Repository<NursingNoteAmendment>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async createBed(dto: CreateBedRequestDto, tenantId: string, facilityId: string): Promise<BedResponseDto> {
    return this.auditService.audited(
      manager =>
        manager.withRepository(this.beds).save(this.beds.create({ tenantId, facilityId, code: dto.code, ward: dto.ward, status: 'available' })),
      bed => ({ action: 'CREATE', resourceType: 'bed', resourceId: bed.id, tenantId, facilityId, afterSummary: { code: bed.code } })
    )
  }

  async listBeds(tenantId: string, facilityId: string): Promise<BedResponseDto[]> {
    return this.beds.find({ where: { tenantId, facilityId }, order: { ward: 'ASC', code: 'ASC' } })
  }

  /**
   * Cambio manual de estado (aseo terminado, mantenimiento, activar/retirar aislamiento). Condicional sobre el estado
   * leído: si otra operación cambió la cama entre medio, 409. Ocupar/liberar camas solo por admisión, traslado y egreso.
   */
  async setBedStatus(id: string, dto: UpdateBedStatusRequestDto, tenantId: string, facilityId: string, userId: string): Promise<BedResponseDto> {
    const bed = await this.beds.findOne({ where: { id, tenantId, facilityId } })
    if (!bed) throw new NotFoundException('Bed not found')
    if (!BED_MANUAL_TRANSITIONS[bed.status].includes(dto.status)) {
      throw new ConflictException(`Bed cannot change manually from ${bed.status} to ${dto.status}`)
    }
    if (dto.status === 'isolation' && !dto.isolationType) throw new BadRequestException('isolationType is required for isolation')
    const isolationType = dto.status === 'isolation' ? (dto.isolationType ?? null) : null
    return this.auditService.audited(
      async manager => {
        const result = await manager
          .getRepository(Bed)
          .update(
            { id, tenantId, facilityId, status: bed.status },
            { status: dto.status, isolationType, statusReason: dto.reason?.trim() || null, statusChangedBy: userId }
          )
        if (result.affected !== 1) throw new ConflictException('Bed status changed concurrently; reload and retry')
        return manager.getRepository(Bed).findOneOrFail({ where: { id, tenantId } })
      },
      updated => ({
        action: 'STATE_CHANGE',
        resourceType: 'bed',
        resourceId: id,
        tenantId,
        facilityId,
        beforeSummary: { status: bed.status, isolationType: bed.isolationType },
        afterSummary: { status: updated.status, isolationType: updated.isolationType, reason: updated.statusReason }
      })
    )
  }

  async bedHistory(id: string, tenantId: string, facilityId: string): Promise<BedStatusHistoryResponseDto[]> {
    const bed = await this.beds.findOne({ where: { id, tenantId, facilityId } })
    if (!bed) throw new NotFoundException('Bed not found')
    const rows: Array<Record<string, any>> = await this.dataSource.query(
      `SELECT "from_status", "to_status", "isolation_type", "reason", "changed_by", "changed_at"
       FROM "bed_status_history" WHERE "bed_id" = $1 AND "tenant_id" = $2 ORDER BY "changed_at" ASC`,
      [id, tenantId]
    )
    return rows.map(row => ({
      fromStatus: row.from_status,
      toStatus: row.to_status,
      isolationType: row.isolation_type,
      reason: row.reason,
      changedBy: row.changed_by,
      changedAt: row.changed_at
    }))
  }

  /**
   * Ingreso: un paciente solo puede tener UNA hospitalización activa y una cama solo un ocupante.
   * Ambas reglas las garantiza la BD (índices únicos parciales); aquí se validan antes para dar un error claro.
   */
  async admit(dto: AdmitPatientRequestDto, tenantId: string, facilityId: string, userId: string): Promise<AdmissionResponseDto> {
    try {
      return await this.dataSource.transaction(async manager => {
        const encounter = await manager
          .getRepository(Encounter)
          .findOne({ where: { id: dto.encounterId, tenantId, facilityId }, lock: { mode: 'pessimistic_read' } })
        if (!encounter) throw new NotFoundException('Encounter not found')
        if (encounter.status !== 'open') throw new ConflictException('Admission requires an open encounter')

        const alreadyAdmitted = await manager.getRepository(Admission).findOne({
          where: { tenantId, patientId: encounter.patientId, status: 'active' }
        })
        if (alreadyAdmitted) throw new ConflictException('Patient already has an active admission; transfer the bed instead of admitting again')

        const bed = await manager.getRepository(Bed).findOne({ where: { id: dto.bedId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
        if (!bed || bed.status !== 'available') throw new ConflictException('Bed is not available')
        const occupied = await manager.getRepository(BedAssignment).findOne({ where: { bedId: bed.id, tenantId, facilityId, releasedAt: IsNull() } })
        if (occupied) throw new ConflictException('Bed is already assigned')

        const admission = await manager.getRepository(Admission).save(
          manager.getRepository(Admission).create({
            tenantId,
            facilityId,
            patientId: encounter.patientId,
            encounterId: encounter.id,
            admittedBy: userId,
            status: 'active',
            admittedAt: new Date(),
            dischargedAt: null
          })
        )
        await manager.getRepository(BedAssignment).save(
          manager.getRepository(BedAssignment).create({
            tenantId,
            facilityId,
            admissionId: admission.id,
            bedId: bed.id,
            assignedBy: userId,
            assignedAt: new Date(),
            releasedAt: null
          })
        )
        await this.occupyBed(manager, bed, dto.isolationType ?? null, userId, 'Ingreso')
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'admission',
            resourceId: admission.id,
            tenantId,
            facilityId,
            afterSummary: { patientId: admission.patientId, bedId: bed.id, isolationType: dto.isolationType ?? null }
          },
          manager
        )
        return {
          id: admission.id,
          patientId: admission.patientId,
          encounterId: admission.encounterId,
          status: admission.status,
          admittedAt: admission.admittedAt
        }
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('Patient already has an active admission or the bed was just assigned to someone else')
      }
      throw error
    }
  }

  async discharge(id: string, tenantId: string, facilityId: string, userId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const admission = await manager
        .getRepository(Admission)
        .findOne({ where: { id, tenantId, facilityId, status: 'active' }, lock: { mode: 'pessimistic_write' } })
      if (!admission) throw new NotFoundException('Admission not found')
      admission.status = 'discharged'
      admission.dischargedAt = new Date()
      await manager.getRepository(Admission).save(admission)
      const active = await manager.getRepository(BedAssignment).find({ where: { admissionId: id, tenantId, facilityId, releasedAt: IsNull() } })
      await manager.getRepository(BedAssignment).update({ admissionId: id, tenantId, facilityId, releasedAt: IsNull() }, { releasedAt: new Date() })
      // Tras el egreso la cama no queda libre: pasa a aseo terminal.
      for (const assignment of active) await this.releaseBedToCleaning(manager, assignment.bedId, tenantId, userId, 'Egreso')
      await this.auditService.record(
        { action: 'STATE_CHANGE', resourceType: 'admission', resourceId: id, tenantId, facilityId, afterSummary: { status: 'discharged' } },
        manager
      )
    })
  }

  async transfer(id: string, dto: TransferBedRequestDto, tenantId: string, facilityId: string, userId: string): Promise<void> {
    try {
      await this.dataSource.transaction(async manager => {
        const admission = await manager
          .getRepository(Admission)
          .findOne({ where: { id, tenantId, facilityId, status: 'active' }, lock: { mode: 'pessimistic_write' } })
        if (!admission) throw new NotFoundException('Admission not found')
        const target = await manager
          .getRepository(Bed)
          .findOne({ where: { id: dto.bedId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
        if (!target || target.status !== 'available') throw new ConflictException('Target bed is not available')
        const occupied = await manager
          .getRepository(BedAssignment)
          .findOne({ where: { bedId: target.id, tenantId, facilityId, releasedAt: IsNull() } })
        if (occupied) throw new ConflictException('Target bed is already assigned')
        const current = await manager
          .getRepository(BedAssignment)
          .findOne({ where: { admissionId: id, tenantId, facilityId, releasedAt: IsNull() }, lock: { mode: 'pessimistic_write' } })
        let originIsolation: BedIsolationType | null = null
        if (current) {
          current.releasedAt = new Date()
          await manager.getRepository(BedAssignment).save(current)
          originIsolation = await this.releaseBedToCleaning(manager, current.bedId, tenantId, userId, dto.reason?.trim() || 'Traslado')
        }
        await manager
          .getRepository(BedAssignment)
          .save(
            manager
              .getRepository(BedAssignment)
              .create({ tenantId, facilityId, admissionId: id, bedId: target.id, assignedBy: userId, assignedAt: new Date(), releasedAt: null })
          )
        await this.occupyBed(manager, target, dto.isolationType ?? originIsolation, userId, dto.reason?.trim() || 'Traslado')
        await this.auditService.record(
          {
            action: 'STATE_CHANGE',
            resourceType: 'admission',
            resourceId: id,
            tenantId,
            facilityId,
            afterSummary: { action: 'transferred', fromBedId: current?.bedId ?? null, bedId: target.id }
          },
          manager
        )
      })
    } catch (error) {
      if (this.isUniqueViolation(error)) throw new ConflictException('Target bed was just assigned to someone else')
      throw error
    }
  }

  /** La admisión se bloquea en modo compartido: una nota no puede entrar después de un egreso simultáneo. */
  async addNursingNote(id: string, dto: CreateNursingNoteRequestDto, tenantId: string, facilityId: string, userId: string) {
    return this.dataSource.transaction(async manager => {
      const admission = await manager
        .getRepository(Admission)
        .findOne({ where: { id, tenantId, facilityId, status: 'active' }, lock: { mode: 'pessimistic_read' } })
      if (!admission) throw new NotFoundException('Admission not found')
      const note = await manager
        .getRepository(NursingNote)
        .save(manager.getRepository(NursingNote).create({ tenantId, facilityId, admissionId: id, authorUserId: userId, content: dto.content }))
      await this.auditService.record(
        { action: 'CREATE', resourceType: 'nursing_note', resourceId: note.id, tenantId, facilityId, afterSummary: { admissionId: id } },
        manager
      )
      return { id: note.id, admissionId: note.admissionId, content: note.content, createdAt: note.createdAt }
    })
  }

  /**
   * Censo de ingresos activos de la sede. Solo activos: un ingreso activo en la sede ya da relación de atención
   * a su personal, así que el listado no amplía el acceso a pacientes (los egresados quedarían fuera de esa regla).
   */
  async listActiveAdmissions(tenantId: string, facilityId: string): Promise<AdmissionCensusResponseDto[]> {
    const rows: Array<Record<string, any>> = await this.dataSource.query(
      `SELECT a."id", a."patient_id", a."encounter_id", a."status", a."admitted_at",
              concat_ws(' ', p."firstname", p."middlename", p."lastname", p."secondlastname") AS "patient_name",
              b."id" AS "bed_id", b."code" AS "bed_code", b."ward"
         FROM "admissions" a
         JOIN "patients" p ON p."id" = a."patient_id" AND p."tenant_id" = a."tenant_id"
         LEFT JOIN "bed_assignments" ba ON ba."admission_id" = a."id" AND ba."released_at" IS NULL
         LEFT JOIN "beds" b ON b."id" = ba."bed_id"
        WHERE a."tenant_id" = $1 AND a."facility_id" = $2 AND a."status" = 'active'
        ORDER BY b."ward" NULLS LAST, b."code" NULLS LAST, a."admitted_at"
        LIMIT 1000`,
      [tenantId, facilityId]
    )
    return rows.map(r => ({
      id: r.id,
      patientId: r.patient_id,
      encounterId: r.encounter_id,
      status: r.status,
      admittedAt: r.admitted_at,
      patientName: r.patient_name,
      bedId: r.bed_id,
      bedCode: r.bed_code,
      ward: r.ward
    }))
  }

  /** Notas del ingreso con sus enmiendas (el original es inmutable; las enmiendas se muestran aparte). */
  async listNursingNotes(id: string, tenantId: string, facilityId: string) {
    const admission = await this.admissions.findOne({ where: { id, tenantId, facilityId } })
    if (!admission) throw new NotFoundException('Admission not found')
    const notes = await this.notes.find({ where: { admissionId: id, tenantId, facilityId }, order: { createdAt: 'ASC' } })
    const amendments = notes.length
      ? await this.amendments.find({ where: { tenantId, facilityId, nursingNoteId: In(notes.map(n => n.id)) }, order: { createdAt: 'ASC' } })
      : []
    return notes.map(note => ({
      ...note,
      amendments: amendments
        .filter(a => a.nursingNoteId === note.id)
        .map(a => ({ id: a.id, nursingNoteId: a.nursingNoteId, authorUserId: a.authorUserId, content: a.content, reason: a.reason, createdAt: a.createdAt }))
    }))
  }

  /** Las enmiendas se admiten también tras el egreso (corrección con motivo; el original es inmutable). */
  async amendNursingNote(noteId: string, dto: CreateNursingNoteAmendmentRequestDto, tenantId: string, facilityId: string, userId: string) {
    const note = await this.notes.findOne({ where: { id: noteId, tenantId, facilityId } })
    if (!note) throw new NotFoundException('Nursing note not found')
    return this.auditService.audited(
      manager =>
        manager
          .withRepository(this.amendments)
          .save(
            this.amendments.create({ tenantId, facilityId, nursingNoteId: noteId, authorUserId: userId, content: dto.content, reason: dto.reason })
          ),
      amendment => ({
        action: 'CREATE',
        resourceType: 'nursing_note_amendment',
        resourceId: amendment.id,
        tenantId,
        facilityId,
        afterSummary: { nursingNoteId: noteId }
      })
    )
  }

  /** available → occupied | isolation (condicional: si la cama cambió entre medio, 409). */
  private async occupyBed(manager: EntityManager, bed: Bed, isolationType: BedIsolationType | null, userId: string, reason: string): Promise<void> {
    const result = await manager
      .getRepository(Bed)
      .update(
        { id: bed.id, tenantId: bed.tenantId, status: 'available' },
        { status: isolationType ? 'isolation' : 'occupied', isolationType, statusReason: reason, statusChangedBy: userId }
      )
    if (result.affected !== 1) throw new ConflictException('Bed is not available')
  }

  /** occupied | isolation → cleaning. Devuelve el aislamiento que tenía (para conservarlo en un traslado). */
  private async releaseBedToCleaning(
    manager: EntityManager,
    bedId: string,
    tenantId: string,
    userId: string,
    reason: string
  ): Promise<BedIsolationType | null> {
    const bed = await manager.getRepository(Bed).findOne({ where: { id: bedId, tenantId }, lock: { mode: 'pessimistic_write' } })
    if (!bed || !BED_OCCUPIED_STATUSES.includes(bed.status)) return null
    await manager
      .getRepository(Bed)
      .update({ id: bedId, tenantId }, { status: 'cleaning', isolationType: null, statusReason: reason, statusChangedBy: userId })
    return bed.isolationType
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  }
}
