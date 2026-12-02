import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PatientService } from 'src/patient/patient.service'
import { Membership } from 'src/iam/model/membership.entity'
import { FacilityAssignment } from 'src/iam/model/facility-assignment.entity'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { Encounter, EncounterStatus } from './model/encounter.entity'
import { ClinicalNote } from './model/clinical-note.entity'
import { defaultNoteConfidentiality, isDefaultConfidentialCode, isDiagnosisHiddenFromPortal } from './confidentiality/clinical-confidentiality'
import { VitalSign } from './model/vital-sign.entity'
import { Diagnosis } from './model/diagnosis.entity'
import { CreateEncounterRequestDto } from './dto/request/create-encounter-request.dto'
import { CreateClinicalNoteRequestDto } from './dto/request/create-clinical-note-request.dto'
import { CreateVitalSignsRequestDto } from './dto/request/create-vital-signs-request.dto'
import { CreateDiagnosisRequestDto } from './dto/request/create-diagnosis-request.dto'
import { EncounterResponseDto } from './dto/response/encounter-response.dto'
import { ClinicalNoteResponseDto } from './dto/response/clinical-note-response.dto'
import { VitalSignResponseDto } from './dto/response/vital-sign-response.dto'
import { DiagnosisResponseDto } from './dto/response/diagnosis-response.dto'
import { mapClinicalNoteToDto, mapDiagnosisToDto, mapEncounterToDto, mapVitalSignToDto } from './mapper/clinical-response.mapper'

export interface EncounterFilters {
  patientId?: string
  status?: EncounterStatus
  from?: string
  to?: string
}

@Injectable()
export class ClinicalService {
  constructor(
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(ClinicalNote)
    private readonly noteRepository: Repository<ClinicalNote>,
    @InjectRepository(VitalSign)
    private readonly vitalSignRepository: Repository<VitalSign>,
    @InjectRepository(Diagnosis)
    private readonly diagnosisRepository: Repository<Diagnosis>,
    @InjectRepository(Appointment)
    private readonly appointmentRepository: Repository<Appointment>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    @InjectRepository(FacilityAssignment)
    private readonly facilityAssignmentRepository: Repository<FacilityAssignment>,
    private readonly patientService: PatientService,
    private readonly auditService: AuditService
  ) {}

  async openEncounter(dto: CreateEncounterRequestDto, tenantId: string, facilityId: string, actorUserId: string): Promise<EncounterResponseDto> {
    this.assertFacility(facilityId)
    await this.patientService.findById(dto.patientId, tenantId)
    await this.assertProviderAssigned(dto.providerId, tenantId, facilityId)

    if (dto.appointmentId) {
      const appointment = await this.appointmentRepository.findOne({
        where: { id: dto.appointmentId, tenantId, facilityId }
      })
      if (!appointment) throw new NotFoundException('Appointment not found')
      if (appointment.patientId !== dto.patientId) {
        throw new BadRequestException('Appointment patient does not match encounter patient')
      }
      if (appointment.providerUserId !== dto.providerId) {
        throw new BadRequestException('Appointment provider does not match encounter provider')
      }
      if (appointment.status !== 'scheduled' && appointment.status !== 'checked_in') {
        throw new ConflictException('Appointment cannot originate an encounter in its current status')
      }
    }

    const encounter = this.encounterRepository.create({
      tenantId,
      facilityId,
      patientId: dto.patientId,
      providerUserId: dto.providerId,
      appointmentId: dto.appointmentId ?? null,
      reason: dto.reason ?? null,
      status: 'open',
      openedAt: new Date(),
      openedBy: actorUserId
    })

    try {
      const saved = await this.auditService.audited(
        manager => manager.withRepository(this.encounterRepository).save(encounter),
        saved => ({
          action: 'CREATE',
          resourceType: 'encounter',
          resourceId: saved.id,
          tenantId,
          facilityId,
          afterSummary: { patientId: saved.patientId, providerId: saved.providerUserId, status: saved.status }
        })
      )
      return mapEncounterToDto(saved)
    } catch (error) {
      if (this.isUniqueViolation(error)) throw new ConflictException('An encounter already exists for this appointment')
      throw error
    }
  }

  async findAll(tenantId: string, facilityId: string, filters: EncounterFilters = {}): Promise<EncounterResponseDto[]> {
    this.assertFacility(facilityId)
    const query = this.encounterRepository
      .createQueryBuilder('encounter')
      .where('encounter.tenant_id = :tenantId', { tenantId })
      .andWhere('encounter.facility_id = :facilityId', { facilityId })

    if (filters.patientId) query.andWhere('encounter.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.status) query.andWhere('encounter.status = :status', { status: filters.status })
    if (filters.from) query.andWhere('encounter.opened_at >= :from', { from: this.parseDate(filters.from, 'from') })
    if (filters.to) query.andWhere('encounter.opened_at <= :to', { to: this.parseDate(filters.to, 'to') })

    const encounters = await query.orderBy('encounter.opened_at', 'DESC').getMany()
    await this.auditService.record({
      action: 'READ',
      resourceType: 'encounter',
      tenantId,
      facilityId,
      afterSummary: { count: encounters.length, patientId: filters.patientId ?? null }
    })
    return encounters.map(encounter => mapEncounterToDto(encounter))
  }

  async findById(id: string, tenantId: string, facilityId: string): Promise<EncounterResponseDto> {
    this.assertFacility(facilityId)
    const encounter = await this.encounterRepository.findOne({
      where: { id, tenantId, facilityId },
      relations: { notes: true, vitalSigns: true, diagnoses: true }
    })
    if (!encounter) throw new NotFoundException('Encounter not found')

    encounter.notes?.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    encounter.vitalSigns?.sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime())
    encounter.diagnoses?.sort((a, b) => a.diagnosedAt.getTime() - b.diagnosedAt.getTime())

    await this.auditService.record({
      action: 'READ',
      resourceType: 'clinical_record',
      resourceId: encounter.id,
      tenantId,
      facilityId,
      afterSummary: { patientId: encounter.patientId }
    })
    return mapEncounterToDto(encounter, {
      notes: encounter.notes,
      vitalSigns: encounter.vitalSigns,
      diagnoses: encounter.diagnoses
    })
  }

  /**
   * Firma (cierre) del encuentro. La firma el profesional del encuentro; otra persona solo vía `closeOnBehalf`
   * (permiso clinical:close_any) con motivo. Exige un diagnóstico principal vigente. La BD hace cumplir ambas reglas.
   */
  async closeEncounter(
    id: string,
    tenantId: string,
    facilityId: string,
    actorUserId: string,
    onBehalfReason?: string
  ): Promise<EncounterResponseDto> {
    this.assertFacility(facilityId)
    const encounter = await this.getEncounterOrFail(id, tenantId, facilityId)
    if (encounter.status === 'closed') throw new ConflictException('Encounter is already closed')
    const reason = onBehalfReason?.trim() || null
    if (!reason && encounter.providerUserId !== actorUserId) {
      throw new ForbiddenException('Only the encounter provider can sign (close) it; use close-on-behalf with a reason')
    }
    const hasPrimary = await this.diagnosisRepository
      .createQueryBuilder('d')
      .where('d.encounter_id = :id AND d.tenant_id = :tenantId AND d.diagnosis_type = :primary', { id, tenantId, primary: 'primary' })
      .andWhere('NOT EXISTS (SELECT 1 FROM "diagnoses" s WHERE s."amends_diagnosis_id" = d."id")')
      .getExists()
    if (!hasPrimary) throw new ConflictException('A current primary diagnosis is required before closing the encounter')

    // Cierre condicional: solo uno de dos cierres simultáneos gana; el registro queda sellado (trigger encounter_guard).
    // clock_timestamp(): hora real del sellado (now() sería el inicio de la transacción, anterior a lo que esperó en bloqueos).
    const saved = await this.auditService.audited(
      async manager => {
        const result = await manager
          .createQueryBuilder()
          .update(Encounter)
          .set({ status: 'closed', closedAt: () => 'clock_timestamp()', closedBy: actorUserId, closeOnBehalfReason: reason })
          .where('id = :id AND tenant_id = :tenantId AND facility_id = :facilityId AND status = :open', { id, tenantId, facilityId, open: 'open' })
          .execute()
        if (result.affected !== 1) throw new ConflictException('Encounter is already closed')
        return manager.getRepository(Encounter).findOneOrFail({ where: { id, tenantId, facilityId } })
      },
      saved => ({
        action: 'STATE_CHANGE',
        resourceType: 'encounter',
        resourceId: saved.id,
        tenantId,
        facilityId,
        beforeSummary: { status: 'open' },
        afterSummary: { status: 'closed', signedBy: actorUserId, onBehalf: !!reason, reason }
      })
    )
    return mapEncounterToDto(saved)
  }

  async addNote(
    encounterId: string,
    dto: CreateClinicalNoteRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string
  ): Promise<ClinicalNoteResponseDto> {
    this.assertFacility(facilityId)
    const encounter = await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    this.assertWritable(encounter, !!dto.amendsNoteId)

    let previousConfidential: boolean | null = null
    if (dto.amendsNoteId) {
      const amended = await this.noteRepository.findOne({
        where: { id: dto.amendsNoteId, encounterId, tenantId, facilityId }
      })
      if (!amended) throw new BadRequestException('Amended note does not belong to this encounter')
      if (!dto.amendmentReason) throw new BadRequestException('amendmentReason is required when amending a note')
      const superseded = await this.noteRepository.exists({ where: { amendsNoteId: dto.amendsNoteId, tenantId } })
      if (superseded) throw new ConflictException('This note version was already amended; amend the current version instead')
      previousConfidential = amended.confidential ?? false
    } else if (dto.amendmentReason) {
      throw new BadRequestException('amendmentReason requires amendsNoteId')
    }

    // Nota nueva sin marca explícita: confidencial si la atención ya tiene un diagnóstico confidencial vigente.
    const autoConfidential =
      dto.confidential === undefined && !dto.amendsNoteId ? await this.encounterHasConfidentialDiagnosis(encounterId, tenantId) : false

    const note = this.noteRepository.create({
      tenantId,
      facilityId,
      encounterId,
      authorUserId: actorUserId,
      noteType: dto.noteType,
      content: dto.content,
      amendsNoteId: dto.amendsNoteId ?? null,
      amendmentReason: dto.amendmentReason ?? null,
      // Marca explícita; si se omite, la enmienda conserva la de la versión anterior y la nota nueva es visible.
      confidential: dto.confidential ?? previousConfidential ?? autoConfidential
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.noteRepository).save(note),
      saved => ({
        action: 'CREATE',
        resourceType: 'clinical_note',
        resourceId: saved.id,
        tenantId,
        facilityId,
        beforeSummary: dto.amendsNoteId ? { confidential: previousConfidential } : null,
        afterSummary: {
          encounterId,
          noteType: saved.noteType,
          amendsNoteId: saved.amendsNoteId,
          confidential: saved.confidential,
          confidentialitySource: dto.confidential !== undefined ? 'explicit' : dto.amendsNoteId ? 'previous_version' : autoConfidential ? 'encounter_diagnosis' : 'default',
          confidentialityChanged: !!dto.amendsNoteId && previousConfidential !== saved.confidential
        }
      })
    )
    return mapClinicalNoteToDto(saved)
  }

  async findNotes(encounterId: string, tenantId: string, facilityId: string): Promise<ClinicalNoteResponseDto[]> {
    this.assertFacility(facilityId)
    await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    const notes = await this.noteRepository.find({
      where: { encounterId, tenantId, facilityId },
      order: { createdAt: 'ASC' }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: 'clinical_note',
      resourceId: encounterId,
      tenantId,
      facilityId,
      afterSummary: { count: notes.length }
    })
    return withVersionInfo(notes.map(mapClinicalNoteToDto), note => note.amendsNoteId)
  }

  async addVitalSigns(
    encounterId: string,
    dto: CreateVitalSignsRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string
  ): Promise<VitalSignResponseDto> {
    this.assertFacility(facilityId)
    const encounter = await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    this.assertWritable(encounter, false)
    if (!this.hasAnyMeasurement(dto)) throw new BadRequestException('At least one vital sign measurement is required')

    const vitalSign = this.vitalSignRepository.create({
      tenantId,
      facilityId,
      encounterId,
      recordedBy: actorUserId,
      measuredAt: dto.measuredAt ? this.parseDate(dto.measuredAt, 'measuredAt') : new Date(),
      temperature: dto.temperature ?? null,
      systolic: dto.systolic ?? null,
      diastolic: dto.diastolic ?? null,
      heartRate: dto.heartRate ?? null,
      respiratoryRate: dto.respiratoryRate ?? null,
      oxygenSaturation: dto.oxygenSaturation ?? null,
      weight: dto.weight ?? null,
      height: dto.height ?? null
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.vitalSignRepository).save(vitalSign),
      saved => ({
        action: 'CREATE',
        resourceType: 'vital_sign',
        resourceId: saved.id,
        tenantId,
        facilityId,
        afterSummary: { encounterId, measuredAt: saved.measuredAt }
      })
    )
    return mapVitalSignToDto(saved)
  }

  async findVitalSigns(encounterId: string, tenantId: string, facilityId: string): Promise<VitalSignResponseDto[]> {
    this.assertFacility(facilityId)
    await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    const vitalSigns = await this.vitalSignRepository.find({
      where: { encounterId, tenantId, facilityId },
      order: { measuredAt: 'ASC' }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: 'vital_sign',
      resourceId: encounterId,
      tenantId,
      facilityId,
      afterSummary: { count: vitalSigns.length }
    })
    return vitalSigns.map(mapVitalSignToDto)
  }

  async addDiagnosis(
    encounterId: string,
    dto: CreateDiagnosisRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string
  ): Promise<DiagnosisResponseDto> {
    this.assertFacility(facilityId)
    const encounter = await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    this.assertWritable(encounter, !!dto.amendsDiagnosisId)

    let previousConfidential: boolean | null = null
    let previousCode: string | null = null
    if (dto.amendsDiagnosisId) {
      const amended = await this.diagnosisRepository.findOne({
        where: { id: dto.amendsDiagnosisId, encounterId, tenantId, facilityId }
      })
      if (!amended) throw new BadRequestException('Amended diagnosis does not belong to this encounter')
      if (!dto.amendmentReason) throw new BadRequestException('amendmentReason is required when amending a diagnosis')
      const superseded = await this.diagnosisRepository.exists({ where: { amendsDiagnosisId: dto.amendsDiagnosisId, tenantId } })
      if (superseded) throw new ConflictException('This diagnosis version was already amended; amend the current version instead')
      previousConfidential = isDiagnosisHiddenFromPortal(amended)
      previousCode = amended.code
    } else if (dto.amendmentReason) {
      throw new BadRequestException('amendmentReason requires amendsDiagnosisId')
    }

    const diagnosis = this.diagnosisRepository.create({
      tenantId,
      facilityId,
      encounterId,
      code: dto.code,
      description: dto.description,
      diagnosisType: dto.diagnosisType ?? 'secondary',
      diagnosedBy: actorUserId,
      diagnosedAt: dto.diagnosedAt ? this.parseDate(dto.diagnosedAt, 'diagnosedAt') : new Date(),
      amendsDiagnosisId: dto.amendsDiagnosisId ?? null,
      amendmentReason: dto.amendmentReason ?? null,
      confidential: dto.confidential ?? this.defaultDiagnosisConfidentiality(dto.code, previousCode, previousConfidential)
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.diagnosisRepository).save(diagnosis),
      saved => ({
        action: 'CREATE',
        resourceType: 'diagnosis',
        resourceId: saved.id,
        tenantId,
        facilityId,
        beforeSummary: dto.amendsDiagnosisId ? { confidential: previousConfidential } : null,
        afterSummary: {
          encounterId,
          code: saved.code,
          diagnosisType: saved.diagnosisType,
          amendsDiagnosisId: saved.amendsDiagnosisId,
          confidential: saved.confidential,
          confidentialitySource: dto.confidential === undefined ? 'default' : 'explicit',
          confidentialityChanged: !!dto.amendsDiagnosisId && previousConfidential !== saved.confidential
        }
      })
    )
    return mapDiagnosisToDto(saved)
  }

  async findDiagnoses(encounterId: string, tenantId: string, facilityId: string): Promise<DiagnosisResponseDto[]> {
    this.assertFacility(facilityId)
    await this.getEncounterOrFail(encounterId, tenantId, facilityId)
    const diagnoses = await this.diagnosisRepository.find({
      where: { encounterId, tenantId, facilityId },
      order: { diagnosedAt: 'ASC' }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: 'diagnosis',
      resourceId: encounterId,
      tenantId,
      facilityId,
      afterSummary: { count: diagnoses.length }
    })
    return withVersionInfo(diagnoses.map(mapDiagnosisToDto), diagnosis => diagnosis.amendsDiagnosisId)
  }

  /**
   * Marca cuando el profesional no la indica: el diagnóstico nuevo toma la regla por defecto (CIE-10 F, VIH, violencia
   * sexual); la enmienda conserva la de la versión anterior, salvo que cambie a un código sensible desde uno que no lo era.
   */
  /** true si algún diagnóstico vigente (no enmendado) de la atención queda oculto del portal. */
  private async encounterHasConfidentialDiagnosis(encounterId: string, tenantId: string): Promise<boolean> {
    const diagnoses = await this.diagnosisRepository
      .createQueryBuilder('d')
      .select(['d.id', 'd.code', 'd.confidential'])
      .where('d.tenant_id = :tenantId', { tenantId })
      .andWhere('d.encounter_id = :encounterId', { encounterId })
      .andWhere('NOT EXISTS (SELECT 1 FROM "diagnoses" newer WHERE newer."amends_diagnosis_id" = d.id)')
      .getMany()
    return defaultNoteConfidentiality(diagnoses)
  }

  private defaultDiagnosisConfidentiality(code: string, previousCode: string | null, previousConfidential: boolean | null): boolean {
    if (previousConfidential === null || previousCode === null) return isDefaultConfidentialCode(code)
    if (!isDefaultConfidentialCode(previousCode) && isDefaultConfidentialCode(code)) return true
    return previousConfidential
  }

  private async getEncounterOrFail(id: string, tenantId: string, facilityId: string): Promise<Encounter> {
    const encounter = await this.encounterRepository.findOne({ where: { id, tenantId, facilityId } })
    if (!encounter) throw new NotFoundException('Encounter not found')
    return encounter
  }

  private async assertProviderAssigned(providerId: string, tenantId: string, facilityId: string): Promise<void> {
    const membership = await this.membershipRepository.findOne({
      where: { userId: providerId, tenantId, status: 'active' }
    })
    if (!membership) throw new BadRequestException('Provider is not an active member of the tenant')

    const assignment = await this.facilityAssignmentRepository.findOne({
      where: { membershipId: membership.id, facilityId, status: 'active' }
    })
    if (!assignment) throw new BadRequestException('Provider is not assigned to the facility')
  }

  /**
   * Encuentro abierto: se registra libremente. Encuentro cerrado (historia sellada): solo enmiendas con motivo,
   * que quedan como versiones nuevas sin tocar el original. La BD lo hace cumplir también (enforce_encounter_writable).
   */
  private assertWritable(encounter: Encounter, isAmendment: boolean): void {
    if (encounter.status !== 'open' && !isAmendment) {
      throw new ConflictException('Encounter is closed: only amendments (amends…Id + amendmentReason) can be added')
    }
  }

  private assertFacility(facilityId: string): void {
    if (!facilityId) throw new ForbiddenException('An active facility context is required')
  }

  private hasAnyMeasurement(dto: CreateVitalSignsRequestDto): boolean {
    return [dto.temperature, dto.systolic, dto.diastolic, dto.heartRate, dto.respiratoryRate, dto.oxygenSaturation, dto.weight, dto.height].some(
      value => value !== undefined
    )
  }

  private parseDate(value: string, field: string): Date {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`${field} must be a valid date`)
    return date
  }

  private isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
  }
}

/** Marca cada versión con su sucesora (si fue enmendada) y si es la vigente. */
function withVersionInfo<T extends { id: string }>(
  items: T[],
  amends: (item: T) => string | null
): Array<T & { supersededById: string | null; isCurrent: boolean }> {
  const successorOf = new Map<string, string>()
  for (const item of items) {
    const previous = amends(item)
    if (previous) successorOf.set(previous, item.id)
  }
  return items.map(item => ({ ...item, supersededById: successorOf.get(item.id) ?? null, isCurrent: !successorOf.has(item.id) }))
}
