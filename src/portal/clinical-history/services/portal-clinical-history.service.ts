import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import { ALLERGY_EFFECTIVE_VERIFICATIONS, ALLERGY_RESOURCE_TYPE } from 'src/allergy/constants/allergy.constants'
import { PatientAllergy } from 'src/allergy/model/patient-allergy.entity'
import { ClinicalNote } from 'src/clinical/model/clinical-note.entity'
import { Diagnosis } from 'src/clinical/model/diagnosis.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { isDiagnosisHiddenFromPortal, portalEncounterReason, PORTAL_RESTRICTED_NOTICE, sensitiveEncounterIdsFrom } from 'src/clinical/confidentiality/clinical-confidentiality'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { PatientDocument } from 'src/patient-document/model/patient-document.entity'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import {
  VISIBLE_DOCUMENT_CATEGORIES,
  VISIBLE_DOCUMENT_SOURCE,
  VISIBLE_ENCOUNTER_STATUS,
  VISIBLE_NOTE_TYPES
} from '../constants/clinical-history.constants'
import {
  PortalClinicalHistoryResponseDto,
  PortalHistoryAllergyDto,
  PortalHistoryDocumentDto,
  PortalHistoryEncounterDto
} from '../dto/response/portal-clinical-history-response.dto'

/**
 * «Mi historia clínica» del portal: atenciones cerradas con sus diagnósticos vigentes (sin versiones enmendadas),
 * notas de egreso, incapacidades y epicrisis; más las alergias vigentes. Excluye diagnósticos y notas marcados como
 * confidenciales (ver clinical-confidentiality.ts): solo se entregan por solicitud formal en el hospital. Solo lectura, limitado al paciente de la
 * sesión y auditado por cada tipo de recurso leído.
 */
@Injectable()
export class PortalClinicalHistoryService {
  constructor(
    @InjectRepository(Encounter) private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(Diagnosis) private readonly diagnosisRepository: Repository<Diagnosis>,
    @InjectRepository(ClinicalNote) private readonly noteRepository: Repository<ClinicalNote>,
    @InjectRepository(PatientAllergy) private readonly allergyRepository: Repository<PatientAllergy>,
    @InjectRepository(PatientDocument) private readonly documentRepository: Repository<PatientDocument>,
    @InjectRepository(ProviderProfile) private readonly profileRepository: Repository<ProviderProfile>,
    @InjectRepository(Facility) private readonly facilityRepository: Repository<Facility>,
    private readonly auditService: AuditService
  ) {}

  async getHistory(patient: PatientContext): Promise<PortalClinicalHistoryResponseDto> {
    const { tenantId, patientId } = patient
    const [allergyRows, encounters] = await Promise.all([
      this.allergyRepository.find({
        where: { tenantId, patientId, clinicalStatus: 'active', verificationStatus: In(ALLERGY_EFFECTIVE_VERIFICATIONS) },
        order: { recordedAt: 'DESC' }
      }),
      this.encounterRepository.find({
        where: { tenantId, patientId, status: VISIBLE_ENCOUNTER_STATUS },
        order: { openedAt: 'DESC' }
      })
    ])

    const encounterIds = encounters.map(e => e.id)
    const [allDiagnoses, allNotes, allDocuments, names] = await Promise.all([
      this.currentDiagnoses(tenantId, encounterIds),
      this.currentDischargeNotes(tenantId, encounterIds),
      encounterIds.length
        ? this.documentRepository.find({
            where: {
              tenantId,
              patientId,
              encounterId: In(encounterIds),
              deletedAt: IsNull(),
              source: VISIBLE_DOCUMENT_SOURCE,
              category: In([...VISIBLE_DOCUMENT_CATEGORIES])
            },
            order: { createdAt: 'DESC' }
          })
        : Promise.resolve([] as PatientDocument[]),
      this.lookupNames(tenantId, encounters)
    ])

    // Lo marcado como confidencial (o legado con código sensible) no sale del servidor hacia el portal.
    const diagnoses = allDiagnoses.filter(d => !isDiagnosisHiddenFromPortal(d))
    const sensitiveEncounters = sensitiveEncounterIdsFrom(allDiagnoses)
    const notes = allNotes.filter(n => !(n.confidential ?? sensitiveEncounters.has(n.encounterId)))
    // Incapacidades y epicrisis de una atención confidencial llevan el diagnóstico: tampoco se entregan por el portal.
    const documents = allDocuments.filter(d => !(d.encounterId && sensitiveEncounters.has(d.encounterId)))

    await this.auditAll(patient, {
      encounter: encounterIds,
      diagnosis: diagnoses.map(d => d.id),
      clinical_note: notes.map(n => n.id),
      [ALLERGY_RESOURCE_TYPE]: allergyRows.map(a => a.id),
      patient_document: documents.map(d => d.id)
    })

    const allergies = allergyRows.filter(a => !a.noKnownAllergies).map(mapAllergy)
    return {
      // Aviso fijo, presente siempre: su presencia no indica si se ocultó algo ni qué.
      restrictedNotice: PORTAL_RESTRICTED_NOTICE,
      noKnownAllergies: allergies.length === 0 && allergyRows.some(a => a.noKnownAllergies),
      allergies,
      encounters: encounters.map(
        (e): PortalHistoryEncounterDto => ({
          id: e.id,
          openedAt: e.openedAt.toISOString(),
          closedAt: e.closedAt ? e.closedAt.toISOString() : null,
          status: e.status,
          reason: portalEncounterReason(e, sensitiveEncounters),
          providerName: names.providers.get(e.providerUserId) ?? null,
          facilityName: names.facilities.get(e.facilityId) ?? null,
          diagnoses: diagnoses
            .filter(d => d.encounterId === e.id)
            .sort((a, b) => rankType(a.diagnosisType) - rankType(b.diagnosisType) || a.diagnosedAt.getTime() - b.diagnosedAt.getTime())
            .map(d => ({ id: d.id, code: d.code, description: d.description, type: d.diagnosisType, diagnosedAt: d.diagnosedAt.toISOString() })),
          dischargeNotes: notes
            .filter(n => n.encounterId === e.id)
            .map(n => ({ id: n.id, content: n.content, createdAt: n.createdAt.toISOString() })),
          disabilityCertificates: documents.filter(d => d.encounterId === e.id && d.category === 'disability_certificate').map(mapDocument),
          dischargeSummaries: documents.filter(d => d.encounterId === e.id && d.category === 'discharge_summary').map(mapDocument)
        })
      )
    }
  }

  /** Diagnósticos de las atenciones, excluyendo los que fueron reemplazados por una enmienda posterior. */
  private async currentDiagnoses(tenantId: string, encounterIds: string[]): Promise<Diagnosis[]> {
    if (encounterIds.length === 0) return []
    return this.diagnosisRepository
      .createQueryBuilder('d')
      .where('d.tenant_id = :tenantId', { tenantId })
      .andWhere('d.encounter_id IN (:...encounterIds)', { encounterIds })
      .andWhere('NOT EXISTS (SELECT 1 FROM "diagnoses" newer WHERE newer."amends_diagnosis_id" = d.id)')
      .getMany()
  }

  /** Notas de egreso (versión vigente). Las de evolución e ingreso no se exponen en el portal. */
  private async currentDischargeNotes(tenantId: string, encounterIds: string[]): Promise<ClinicalNote[]> {
    if (encounterIds.length === 0) return []
    return this.noteRepository
      .createQueryBuilder('n')
      .where('n.tenant_id = :tenantId', { tenantId })
      .andWhere('n.encounter_id IN (:...encounterIds)', { encounterIds })
      .andWhere('n.note_type IN (:...types)', { types: [...VISIBLE_NOTE_TYPES] })
      .andWhere('NOT EXISTS (SELECT 1 FROM "clinical_notes" newer WHERE newer."amends_note_id" = n.id)')
      .orderBy('n.created_at', 'ASC')
      .getMany()
  }

  private async lookupNames(tenantId: string, encounters: Encounter[]) {
    const providerIds = [...new Set(encounters.map(e => e.providerUserId))]
    const facilityIds = [...new Set(encounters.map(e => e.facilityId))]
    const [profiles, facilities] = await Promise.all([
      providerIds.length
        ? this.profileRepository.find({ where: { tenantId, userId: In(providerIds) }, select: { id: true, userId: true, displayName: true } })
        : Promise.resolve([] as ProviderProfile[]),
      facilityIds.length
        ? this.facilityRepository.find({ where: { tenantId, id: In(facilityIds) }, select: { id: true, name: true } })
        : Promise.resolve([] as Facility[])
    ])
    return {
      providers: new Map<string, string>(profiles.map(p => [p.userId, p.displayName])),
      facilities: new Map<string, string>(facilities.map(f => [f.id, f.name]))
    }
  }

  private async auditAll(patient: PatientContext, idsByType: Record<string, string[]>): Promise<void> {
    for (const [resourceType, ids] of Object.entries(idsByType)) {
      await this.auditService.record({
        action: 'READ',
        resourceType,
        resourceId: null,
        tenantId: patient.tenantId,
        actorUserId: patient.userId,
        afterSummary: { patientId: patient.patientId, via: 'portal', purpose: 'clinical_history', count: ids.length, ids }
      })
    }
  }
}

function rankType(type: string): number {
  return type === 'primary' ? 0 : 1
}

function mapAllergy(a: PatientAllergy): PortalHistoryAllergyDto {
  return {
    id: a.id,
    substance: a.substance,
    type: a.type,
    category: a.category,
    criticality: a.criticality,
    reactionSeverity: a.reactionSeverity,
    manifestations: a.manifestations ?? [],
    verificationStatus: a.verificationStatus,
    onsetDate: a.onsetDate
  }
}

function mapDocument(d: PatientDocument): PortalHistoryDocumentDto {
  return {
    id: d.id,
    category: d.category,
    title: d.title,
    description: d.description,
    originalName: d.originalName,
    createdAt: d.createdAt.toISOString()
  }
}
