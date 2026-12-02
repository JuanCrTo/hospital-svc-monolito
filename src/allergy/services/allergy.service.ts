import { DrugClassMatch, findDrugClassMatch } from '../utils/drug-class.util'
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, FindOptionsWhere, In, Not, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Medication } from 'src/pharmacy/model/medication.entity'
import {
  ALLERGY_EFFECTIVE_VERIFICATIONS,
  ALLERGY_RESOURCE_TYPE,
  AllergyConflictMatchType,
  MIN_SUBSTANCE_MATCH_LENGTH,
  NO_KNOWN_ALLERGIES_LABEL
} from '../constants/allergy.constants'
import { AllergyFilters } from '../interfaces/allergy.interface'
import { PatientAllergy } from '../model/patient-allergy.entity'
import { CreateAllergyRequestDto, UpdateAllergyRequestDto } from '../dto/request/allergy-request.dto'
import {
  AllergyCheckResponseDto,
  AllergyConflictResponseDto,
  AllergyResponseDto,
  PortalAllergyResponseDto
} from '../dto/response/allergy-response.dto'
import { mapAllergyToDto, mapAllergyToPortalDto } from '../mapper/allergy-response.mapper'

/** Normaliza texto para comparar: minúsculas, sin tildes ni espacios extra. */
const normalize = (value: string | null | undefined): string =>
  (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Coincidencia exacta o parcial (en ambos sentidos) con longitud mínima para evitar falsos positivos. */
const textMatches = (a: string, b: string): boolean => {
  if (!a || !b) return false
  if (a === b) return true
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  return shorter.length >= MIN_SUBSTANCE_MATCH_LENGTH && longer.includes(shorter)
}

@Injectable()
export class AllergyService {
  constructor(
    @InjectRepository(PatientAllergy)
    private readonly allergyRepository: Repository<PatientAllergy>,
    @InjectRepository(Medication)
    private readonly medicationRepository: Repository<Medication>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    private readonly portalPatientService: PortalPatientService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async list(tenantId: string, patientId: string, filters: AllergyFilters = {}): Promise<AllergyResponseDto[]> {
    await this.portalPatientService.assertPatientExists(patientId, tenantId)
    const where: FindOptionsWhere<PatientAllergy> = { tenantId, patientId }
    if (filters.clinicalStatus) where.clinicalStatus = filters.clinicalStatus
    if (filters.category) where.category = filters.category
    if (filters.verificationStatus) where.verificationStatus = filters.verificationStatus
    else if (!filters.includeEnteredInError) where.verificationStatus = Not('entered-in-error')

    const allergies = await this.allergyRepository.find({ where, order: { clinicalStatus: 'ASC', criticality: 'ASC', recordedAt: 'DESC' } })
    await this.auditService.record({
      action: 'READ',
      resourceType: ALLERGY_RESOURCE_TYPE,
      tenantId,
      afterSummary: { patientId, count: allergies.length }
    })
    return allergies.map(mapAllergyToDto)
  }

  async findOne(tenantId: string, patientId: string, id: string): Promise<AllergyResponseDto> {
    const allergy = await this.getOrFail(this.allergyRepository, tenantId, patientId, id)
    await this.auditService.record({ action: 'READ', resourceType: ALLERGY_RESOURCE_TYPE, resourceId: id, tenantId, afterSummary: { patientId } })
    return mapAllergyToDto(allergy)
  }

  /** Portal: solo las del propio paciente, sin registros marcados como error. */
  async listForPortal(tenantId: string, patientId: string): Promise<PortalAllergyResponseDto[]> {
    const allergies = await this.allergyRepository.find({
      where: { tenantId, patientId, verificationStatus: Not('entered-in-error') },
      order: { clinicalStatus: 'ASC', recordedAt: 'DESC' }
    })
    await this.auditService.record({
      action: 'READ',
      resourceType: ALLERGY_RESOURCE_TYPE,
      tenantId,
      afterSummary: { patientId, count: allergies.length, channel: 'portal' }
    })
    return allergies.map(mapAllergyToPortalDto)
  }

  async create(dto: CreateAllergyRequestDto, tenantId: string, patientId: string, userId: string): Promise<AllergyResponseDto> {
    await this.portalPatientService.assertPatientExists(patientId, tenantId)
    if (dto.encounterId) await this.assertEncounter(tenantId, patientId, dto.encounterId)

    const nka = dto.noKnownAllergies === true
    let medication: Medication | null = null
    if (!nka && dto.medicationId) {
      if (dto.category !== 'medication') throw new BadRequestException('medicationId is only allowed for category "medication"')
      medication = await this.medicationRepository.findOne({ where: { id: dto.medicationId, tenantId } })
      if (!medication) throw new NotFoundException('Medication not found')
    }

    const clinicalStatus = dto.clinicalStatus ?? 'active'
    const verificationStatus = dto.verificationStatus ?? (nka ? 'confirmed' : 'unconfirmed')

    const { saved } = await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(PatientAllergy)
        let inactivated: string[] = []
        if (nka && clinicalStatus === 'active') await this.assertNkaAllowed(manager, tenantId, patientId)
        if (!nka && this.isEffectiveActive(clinicalStatus, verificationStatus))
          inactivated = await this.inactivateNka(manager, tenantId, patientId, userId)

        const entity = repository.create({
          tenantId,
          patientId,
          encounterId: dto.encounterId ?? null,
          medicationId: medication?.id ?? null,
          noKnownAllergies: nka,
          type: nka ? 'allergy' : dto.type,
          category: nka ? 'other' : dto.category,
          substance: nka ? NO_KNOWN_ALLERGIES_LABEL : dto.substance?.trim() || medication?.activeIngredient || medication?.name,
          criticality: nka ? 'unable-to-assess' : (dto.criticality ?? 'unable-to-assess'),
          reactionSeverity: nka ? null : (dto.reactionSeverity ?? null),
          manifestations: nka ? [] : (dto.manifestations ?? []),
          clinicalStatus,
          verificationStatus,
          onsetDate: nka ? null : (dto.onsetDate ?? null),
          notes: dto.notes ?? null,
          recordedBy: userId
        })
        return { saved: await this.saveHandlingNkaRace(repository, entity), inactivatedNkaIds: inactivated }
      },
      ({ saved, inactivatedNkaIds }) => ({
        action: 'CREATE',
        resourceType: ALLERGY_RESOURCE_TYPE,
        resourceId: saved.id,
        actorUserId: userId,
        tenantId,
        afterSummary: {
          patientId,
          noKnownAllergies: saved.noKnownAllergies,
          category: saved.category,
          medicationId: saved.medicationId,
          clinicalStatus: saved.clinicalStatus,
          verificationStatus: saved.verificationStatus,
          inactivatedNkaIds
        }
      })
    )
    return mapAllergyToDto(saved)
  }

  async update(id: string, dto: UpdateAllergyRequestDto, tenantId: string, patientId: string, userId: string): Promise<AllergyResponseDto> {
    const { saved } = await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(PatientAllergy)
        const allergy = await this.getOrFail(repository, tenantId, patientId, id)
        if (allergy.verificationStatus === 'entered-in-error') throw new ConflictException('An allergy entered in error cannot be modified')
        const snapshot = { clinicalStatus: allergy.clinicalStatus, verificationStatus: allergy.verificationStatus, criticality: allergy.criticality }

        if (allergy.noKnownAllergies) {
          // En NKA solo aplican estado, verificación y notas.
          if (dto.criticality || dto.reactionSeverity || dto.manifestations || dto.onsetDate)
            throw new BadRequestException('Only status, verification and notes can be changed on a "no known allergies" record')
        } else {
          if (dto.criticality !== undefined) allergy.criticality = dto.criticality
          if (dto.reactionSeverity !== undefined) allergy.reactionSeverity = dto.reactionSeverity
          if (dto.manifestations !== undefined) allergy.manifestations = dto.manifestations
          if (dto.onsetDate !== undefined) allergy.onsetDate = dto.onsetDate
        }
        if (dto.clinicalStatus !== undefined) allergy.clinicalStatus = dto.clinicalStatus
        if (dto.verificationStatus !== undefined) allergy.verificationStatus = dto.verificationStatus
        if (dto.notes !== undefined) allergy.notes = dto.notes
        allergy.updatedBy = userId

        let inactivated: string[] = []
        const nowActive = allergy.clinicalStatus === 'active' && snapshot.clinicalStatus !== 'active'
        if (allergy.noKnownAllergies && nowActive) await this.assertNkaAllowed(manager, tenantId, patientId, allergy.id)
        if (!allergy.noKnownAllergies && this.isEffectiveActive(allergy.clinicalStatus, allergy.verificationStatus))
          inactivated = await this.inactivateNka(manager, tenantId, patientId, userId)

        return { before: snapshot, saved: await this.saveHandlingNkaRace(repository, allergy), inactivatedNkaIds: inactivated }
      },
      ({ before, saved, inactivatedNkaIds }) => ({
        action: before.clinicalStatus !== saved.clinicalStatus || before.verificationStatus !== saved.verificationStatus ? 'STATE_CHANGE' : 'UPDATE',
        resourceType: ALLERGY_RESOURCE_TYPE,
        resourceId: saved.id,
        actorUserId: userId,
        tenantId,
        beforeSummary: before,
        afterSummary: {
          patientId,
          clinicalStatus: saved.clinicalStatus,
          verificationStatus: saved.verificationStatus,
          criticality: saved.criticality,
          inactivatedNkaIds
        }
      })
    )
    return mapAllergyToDto(saved)
  }

  /** Anulación lógica: nunca se borra físicamente. */
  async markEnteredInError(id: string, reason: string, tenantId: string, patientId: string, userId: string): Promise<AllergyResponseDto> {
    const allergy = await this.getOrFail(this.allergyRepository, tenantId, patientId, id)
    if (allergy.verificationStatus === 'entered-in-error') throw new ConflictException('Allergy is already marked as entered in error')
    const before = { clinicalStatus: allergy.clinicalStatus, verificationStatus: allergy.verificationStatus }

    allergy.verificationStatus = 'entered-in-error'
    allergy.clinicalStatus = 'inactive'
    allergy.errorReason = reason.trim()
    allergy.enteredInErrorAt = new Date()
    allergy.enteredInErrorBy = userId
    allergy.updatedBy = userId
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.allergyRepository).save(allergy),
      saved => ({
        action: 'STATE_CHANGE',
        resourceType: ALLERGY_RESOURCE_TYPE,
        resourceId: saved.id,
        actorUserId: userId,
        tenantId,
        beforeSummary: before,
        afterSummary: { patientId, verificationStatus: saved.verificationStatus, reason: saved.errorReason }
      })
    )
    return mapAllergyToDto(saved)
  }

  /**
   * Alergias/intolerancias vigentes del paciente (activas y no refutadas/erróneas), de CUALQUIER categoría:
   * una sustancia farmacológica registrada como "other" o "biologic" también debe bloquear la prescripción.
   * Uso previsto: módulo de farmacia al prescribir/dispensar. No audita (lo hace el llamador).
   */
  async findActiveMedicationAllergies(tenantId: string, patientId: string): Promise<PatientAllergy[]> {
    return this.allergyRepository.find({
      where: {
        tenantId,
        patientId,
        noKnownAllergies: false,
        clinicalStatus: 'active',
        verificationStatus: In(ALLERGY_EFFECTIVE_VERIFICATIONS)
      },
      order: { criticality: 'ASC', recordedAt: 'DESC' }
    })
  }

  /**
   * Cruza medicamentos contra las alergias vigentes del paciente.
   * Coincide por `medicationId` exacto, o por principio activo / nombre comercial (sin tildes, case-insensitive,
   * igualdad o contención con mínimo 4 caracteres). Lanza 404 si algún medicamento no es del tenant.
   * Pensado para farmacia: si `conflicts.length > 0` debe bloquear o exigir justificación al prescribir.
   */
  async checkMedicationsAgainstAllergies(tenantId: string, patientId: string, medicationIds: string[]): Promise<AllergyConflictResponseDto[]> {
    const uniqueIds = [...new Set(medicationIds)]
    if (uniqueIds.length === 0) return []
    const medications = await this.medicationRepository.find({ where: { tenantId, id: In(uniqueIds) } })
    if (medications.length !== uniqueIds.length) {
      const found = new Set(medications.map(medication => medication.id))
      throw new NotFoundException(`Medication not found: ${uniqueIds.filter(id => !found.has(id)).join(', ')}`)
    }

    const allergies = await this.findActiveMedicationAllergies(tenantId, patientId)
    const conflicts: AllergyConflictResponseDto[] = []
    for (const medication of medications) {
      const ingredient = normalize(medication.activeIngredient)
      const name = normalize(medication.name)
      for (const allergy of allergies) {
        const substance = normalize(allergy.substance)
        let matchType: AllergyConflictMatchType | null = null
        let classMatch: DrugClassMatch | null = null
        if (allergy.medicationId === medication.id) matchType = 'medication'
        else if (textMatches(substance, ingredient)) matchType = 'active_ingredient'
        else if (textMatches(substance, name)) matchType = 'name'
        else {
          // Reactividad cruzada por familia (penicilina ↔ amoxicilina, penicilina ↔ cefalosporina, AINEs, sulfas...).
          classMatch = findDrugClassMatch(allergy.substance, `${medication.activeIngredient} ${medication.name}`)
          matchType = classMatch?.matchType ?? null
        }
        if (!matchType) continue
        conflicts.push({
          medicationId: medication.id,
          medicationName: medication.name,
          activeIngredient: medication.activeIngredient,
          allergyId: allergy.id,
          substance: allergy.substance,
          matchType,
          allergyClass: classMatch?.allergyClass.name ?? null,
          medicationClass: classMatch?.medicationClass.name ?? null,
          type: allergy.type,
          criticality: allergy.criticality,
          reactionSeverity: allergy.reactionSeverity,
          verificationStatus: allergy.verificationStatus
        })
      }
    }
    return conflicts
  }

  /** Versión del chequeo para el endpoint del personal (valida paciente y audita). */
  async check(tenantId: string, patientId: string, medicationIds: string[], userId: string): Promise<AllergyCheckResponseDto> {
    await this.portalPatientService.assertPatientExists(patientId, tenantId)
    const [conflicts, nkaCount] = await Promise.all([
      this.checkMedicationsAgainstAllergies(tenantId, patientId, medicationIds),
      this.allergyRepository.count({
        where: { tenantId, patientId, noKnownAllergies: true, clinicalStatus: 'active', verificationStatus: In(ALLERGY_EFFECTIVE_VERIFICATIONS) }
      })
    ])
    await this.auditService.record({
      action: 'READ',
      resourceType: ALLERGY_RESOURCE_TYPE,
      actorUserId: userId,
      tenantId,
      afterSummary: { patientId, operation: 'medication_check', medicationIds, conflicts: conflicts.length }
    })
    return { patientId, hasConflicts: conflicts.length > 0, noKnownAllergies: nkaCount > 0, conflicts }
  }

  private isEffectiveActive(clinicalStatus: string, verificationStatus: string): boolean {
    return clinicalStatus === 'active' && ALLERGY_EFFECTIVE_VERIFICATIONS.includes(verificationStatus as never)
  }

  /** NKA no puede coexistir con alergias activas vigentes ni con otro NKA activo. */
  private async assertNkaAllowed(manager: EntityManager, tenantId: string, patientId: string, excludeId?: string): Promise<void> {
    const repository = manager.getRepository(PatientAllergy)
    const base = { tenantId, patientId, clinicalStatus: 'active' as const, verificationStatus: In(ALLERGY_EFFECTIVE_VERIFICATIONS) }
    const activeAllergies = await repository.count({ where: { ...base, noKnownAllergies: false } })
    if (activeAllergies > 0) throw new ConflictException('Patient has active allergies; "no known allergies" cannot be recorded')
    const activeNka = await repository.count({ where: { ...base, noKnownAllergies: true, ...(excludeId ? { id: Not(excludeId) } : {}) } })
    if (activeNka > 0) throw new ConflictException('Patient already has an active "no known allergies" record')
  }

  /** Al registrar una alergia vigente, el NKA activo pasa a inactivo. */
  private async inactivateNka(manager: EntityManager, tenantId: string, patientId: string, userId: string): Promise<string[]> {
    const repository = manager.getRepository(PatientAllergy)
    const nkas = await repository.find({
      where: { tenantId, patientId, noKnownAllergies: true, clinicalStatus: 'active', verificationStatus: Not('entered-in-error') },
      select: { id: true }
    })
    if (nkas.length === 0) return []
    const ids = nkas.map(nka => nka.id)
    await repository.update({ tenantId, id: In(ids) }, { clinicalStatus: 'inactive', updatedBy: userId })
    return ids
  }

  private async saveHandlingNkaRace(repository: Repository<PatientAllergy>, entity: PatientAllergy): Promise<PatientAllergy> {
    try {
      return await repository.save(entity)
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new ConflictException('Patient already has an active "no known allergies" record')
      throw error
    }
  }

  private async assertEncounter(tenantId: string, patientId: string, encounterId: string): Promise<void> {
    const exists = await this.encounterRepository.exists({ where: { id: encounterId, tenantId, patientId } })
    if (!exists) throw new NotFoundException('Encounter not found for this patient')
  }

  private async getOrFail(repository: Repository<PatientAllergy>, tenantId: string, patientId: string, id: string): Promise<PatientAllergy> {
    const allergy = await repository.findOne({ where: { id, tenantId, patientId } })
    if (!allergy) throw new NotFoundException('Allergy not found')
    return allergy
  }
}
