import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { FindOptionsWhere, IsNull, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { BACKGROUND_AUDIT_RESOURCE } from '../constants/clinical-background.constants'
import { BackgroundActor, BackgroundFilters } from '../interfaces/clinical-background.interface'
import { PatientBackground } from '../model/patient-background.entity'
import { PatientBackgroundVersion } from '../model/patient-background-version.entity'
import { CreateBackgroundRequestDto, UpdateBackgroundRequestDto, VoidBackgroundRequestDto } from '../dto/request/background-request.dto'
import { BackgroundResponseDto, BackgroundSummaryResponseDto, BackgroundVersionResponseDto } from '../dto/response/background-response.dto'
import { mapBackgroundSummary, mapBackgroundToDto } from '../mapper/background-response.mapper'

@Injectable()
export class ClinicalBackgroundService {
  constructor(
    @InjectRepository(PatientBackground)
    private readonly backgroundRepository: Repository<PatientBackground>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(PatientBackgroundVersion)
    private readonly versionRepository: Repository<PatientBackgroundVersion>,
    private readonly portalPatientService: PortalPatientService,
    private readonly auditService: AuditService
  ) {}

  async list(patientId: string, filters: BackgroundFilters, actor: BackgroundActor): Promise<BackgroundResponseDto[]> {
    await this.portalPatientService.assertPatientExists(patientId, actor.tenantId)
    const items = await this.find(patientId, actor.tenantId, filters)
    await this.auditRead(actor.tenantId, patientId, { scope: 'list', count: items.length, ...filters })
    return items.map(item => mapBackgroundToDto(item, { internal: true }))
  }

  async summary(patientId: string, actor: BackgroundActor): Promise<BackgroundSummaryResponseDto> {
    await this.portalPatientService.assertPatientExists(patientId, actor.tenantId)
    const items = await this.find(patientId, actor.tenantId, {})
    await this.auditRead(actor.tenantId, patientId, { scope: 'summary', count: items.length })
    return mapBackgroundSummary(patientId, items, { internal: true })
  }

  async findById(patientId: string, id: string, actor: BackgroundActor): Promise<BackgroundResponseDto> {
    const entity = await this.getOrFail(patientId, id, actor.tenantId)
    await this.auditRead(actor.tenantId, patientId, { scope: 'detail', backgroundId: id })
    return mapBackgroundToDto(entity, { internal: true })
  }

  /** Vista del portal: solo antecedentes vigentes (no anulados) del propio paciente. */
  async summaryForPortal(patientId: string, tenantId: string): Promise<BackgroundSummaryResponseDto> {
    const items = await this.find(patientId, tenantId, {})
    await this.auditRead(tenantId, patientId, { scope: 'portal', count: items.length })
    return mapBackgroundSummary(patientId, items)
  }

  async create(patientId: string, dto: CreateBackgroundRequestDto, actor: BackgroundActor): Promise<BackgroundResponseDto> {
    await this.portalPatientService.assertPatientExists(patientId, actor.tenantId)
    this.assertTypeSpecificFields(dto)
    if (dto.encounterId) await this.assertEncounter(dto.encounterId, patientId, actor.tenantId)

    const entity = this.backgroundRepository.create({
      tenantId: actor.tenantId,
      patientId,
      encounterId: dto.encounterId ?? null,
      type: dto.type,
      description: dto.description.trim(),
      cie10Code: dto.cie10Code ?? null,
      onsetDate: dto.onsetDate ?? null,
      onsetAge: dto.onsetAge ?? null,
      status: dto.status ?? 'activo',
      relationship: dto.relationship ?? null,
      substance: dto.substance ?? null,
      frequency: dto.frequency ?? null,
      quantity: dto.quantity ?? null,
      obstetricData: dto.obstetricData ? { ...dto.obstetricData } : null,
      notes: dto.notes ?? null,
      recordedBy: actor.userId
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.backgroundRepository).save(entity),
      saved => ({
        action: 'CREATE',
        resourceType: BACKGROUND_AUDIT_RESOURCE,
        resourceId: saved.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        afterSummary: { patientId, type: saved.type, status: saved.status, cie10Code: saved.cie10Code, encounterId: saved.encounterId }
      })
    )
    return mapBackgroundToDto(saved, { internal: true })
  }

  /**
   * Cambio de estado/notas con control optimista: se escribe solo si la versión no cambió desde que se leyó
   * (o desde la que el cliente envía). Solo se tocan esas columnas: nunca se puede "des-anular" un registro
   * ni pisar la edición de otro profesional. La versión anterior queda en patient_background_versions (trigger).
   */
  async update(patientId: string, id: string, dto: UpdateBackgroundRequestDto, actor: BackgroundActor): Promise<BackgroundResponseDto> {
    if (dto.status === undefined && dto.notes === undefined) throw new BadRequestException('Nothing to update')
    const entity = await this.getOrFail(patientId, id, actor.tenantId)
    if (entity.voidedAt) throw new ConflictException('Voided background cannot be modified')
    const expectedVersion = dto.version ?? entity.version
    if (expectedVersion !== entity.version) {
      throw new ConflictException(`Background was modified by someone else (current version ${entity.version}); reload before editing`)
    }

    const changes: Partial<PatientBackground> = { version: entity.version + 1, updatedBy: actor.userId }
    if (dto.status !== undefined) changes.status = dto.status
    if (dto.notes !== undefined) changes.notes = dto.notes
    const saved = await this.auditService.audited(
      async manager => {
        const result = await manager
          .getRepository(PatientBackground)
          .update({ id, tenantId: actor.tenantId, patientId, version: expectedVersion, voidedAt: IsNull() }, changes)
        if (result.affected !== 1) throw new ConflictException('Background was modified or voided concurrently; reload before editing')
        return manager.getRepository(PatientBackground).findOneOrFail({ where: { id, tenantId: actor.tenantId } })
      },
      updated => ({
        action: entity.status !== updated.status ? 'STATE_CHANGE' : 'UPDATE',
        resourceType: BACKGROUND_AUDIT_RESOURCE,
        resourceId: updated.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        // Sin texto clínico en la bitácora: el contenido versionado vive en patient_background_versions.
        beforeSummary: { status: entity.status, version: entity.version },
        afterSummary: { status: updated.status, version: updated.version, notesChanged: dto.notes !== undefined && dto.notes !== entity.notes }
      })
    )
    return mapBackgroundToDto(saved, { internal: true })
  }

  /** Anulación lógica con motivo: el registro se conserva y queda sellado. */
  async void(patientId: string, id: string, dto: VoidBackgroundRequestDto, actor: BackgroundActor): Promise<BackgroundResponseDto> {
    const entity = await this.getOrFail(patientId, id, actor.tenantId)
    if (entity.voidedAt) throw new ConflictException('Background is already voided')
    const reason = dto.reason.trim()
    const saved = await this.auditService.audited(
      async manager => {
        const result = await manager
          .getRepository(PatientBackground)
          .createQueryBuilder()
          .update(PatientBackground)
          .set({ voidedAt: () => 'clock_timestamp()', voidedBy: actor.userId, voidReason: reason, version: () => 'version + 1' })
          .where('id = :id AND tenant_id = :tenantId AND patient_id = :patientId AND voided_at IS NULL', { id, tenantId: actor.tenantId, patientId })
          .execute()
        if (result.affected !== 1) throw new ConflictException('Background is already voided')
        return manager.getRepository(PatientBackground).findOneOrFail({ where: { id, tenantId: actor.tenantId } })
      },
      voided => ({
        action: 'STATE_CHANGE',
        resourceType: BACKGROUND_AUDIT_RESOURCE,
        resourceId: voided.id,
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        beforeSummary: { voided: false, version: entity.version },
        afterSummary: { voided: true, version: voided.version, reason }
      })
    )
    return mapBackgroundToDto(saved, { internal: true })
  }

  /** Historial completo de versiones (quién cambió qué y cuándo). */
  async history(patientId: string, id: string, actor: BackgroundActor): Promise<BackgroundVersionResponseDto[]> {
    await this.getOrFail(patientId, id, actor.tenantId)
    const versions = await this.versionRepository.find({ where: { backgroundId: id, tenantId: actor.tenantId }, order: { version: 'ASC' } })
    await this.auditRead(actor.tenantId, patientId, { scope: 'history', backgroundId: id, versions: versions.length })
    return versions.map(version => ({
      version: version.version,
      changeType: version.changeType,
      status: version.status,
      notes: version.notes,
      voidReason: version.voidReason,
      changedBy: version.changedBy,
      changedAt: version.changedAt
    }))
  }

  private async find(patientId: string, tenantId: string, filters: BackgroundFilters): Promise<PatientBackground[]> {
    const where: FindOptionsWhere<PatientBackground> = { tenantId, patientId }
    if (filters.type) where.type = filters.type
    if (filters.status) where.status = filters.status
    if (!filters.includeVoided) where.voidedAt = IsNull()
    return this.backgroundRepository.find({ where, order: { type: 'ASC', createdAt: 'DESC' } })
  }

  private async getOrFail(patientId: string, id: string, tenantId: string): Promise<PatientBackground> {
    const entity = await this.backgroundRepository.findOne({ where: { id, patientId, tenantId } })
    if (!entity) throw new NotFoundException('Background not found')
    return entity
  }

  private async assertEncounter(encounterId: string, patientId: string, tenantId: string): Promise<void> {
    const exists = await this.encounterRepository.exists({ where: { id: encounterId, patientId, tenantId } })
    if (!exists) throw new NotFoundException('Encounter not found for this patient')
  }

  /** Campos exclusivos de ciertos tipos (parentesco, sustancia, datos obstétricos). */
  private assertTypeSpecificFields(dto: CreateBackgroundRequestDto): void {
    if (dto.type === 'familiar' && !dto.relationship) throw new BadRequestException('relationship is required for familiar background')
    if (dto.type !== 'familiar' && dto.relationship) throw new BadRequestException('relationship is only allowed for familiar background')
    if (dto.type === 'toxico' && !dto.substance) throw new BadRequestException('substance is required for toxico background')
    if (dto.type !== 'toxico' && (dto.substance || dto.frequency || dto.quantity)) {
      throw new BadRequestException('substance, frequency and quantity are only allowed for toxico background')
    }
    if (dto.type !== 'gineco_obstetrico' && dto.obstetricData) {
      throw new BadRequestException('obstetricData is only allowed for gineco_obstetrico background')
    }
  }

  private async auditRead(tenantId: string, patientId: string, summary: Record<string, unknown>): Promise<void> {
    await this.auditService.record({
      action: 'READ',
      resourceType: BACKGROUND_AUDIT_RESOURCE,
      resourceId: patientId,
      tenantId,
      afterSummary: summary
    })
  }
}
