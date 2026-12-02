import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Not, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { isPortalVisibleDocument, loadSensitiveEncounterIds, portalEncounterReason } from 'src/clinical/confidentiality/clinical-confidentiality'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PatientDocument } from '../model/patient-document.entity'
import { PortalDocumentEncounterResponseDto } from '../dto/response/portal-document-encounter-response.dto'

/**
 * Atenciones del paciente que tienen documentos ligados, para agrupar «Mis documentos» en el portal.
 * Solo consulta encuentros del paciente de la sesión (tenant + paciente) y expone fecha, motivo,
 * profesional y sede; cada lectura queda auditada.
 */
@Injectable()
export class PatientDocumentEncounterService {
  constructor(
    @InjectRepository(PatientDocument)
    private readonly documentRepository: Repository<PatientDocument>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(ProviderProfile)
    private readonly profileRepository: Repository<ProviderProfile>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    private readonly auditService: AuditService
  ) {}

  async listForPortal(patient: PatientContext): Promise<PortalDocumentEncounterResponseDto[]> {
    const { tenantId, patientId } = patient
    const documents = await this.documentRepository.find({
      where: { tenantId, patientId, deletedAt: IsNull(), encounterId: Not(IsNull()) },
      select: { id: true, encounterId: true, source: true }
    })
    const sensitive = await loadSensitiveEncounterIds(this.documentRepository.manager, tenantId, patientId)
    const counts = new Map<string, number>()
    for (const doc of documents) if (doc.encounterId && isPortalVisibleDocument(doc, sensitive)) counts.set(doc.encounterId, (counts.get(doc.encounterId) ?? 0) + 1)

    const encounterIds = [...counts.keys()]
    const encounters = encounterIds.length
      ? await this.encounterRepository.find({ where: { tenantId, patientId, id: In(encounterIds) }, order: { openedAt: 'DESC' } })
      : []

    const providerIds = [...new Set(encounters.map(e => e.providerUserId))]
    const facilityIds = [...new Set(encounters.map(e => e.facilityId))]
    const profiles: ProviderProfile[] = providerIds.length
      ? await this.profileRepository.find({ where: { tenantId, userId: In(providerIds) }, select: { id: true, userId: true, displayName: true } })
      : []
    const facilities: Facility[] = facilityIds.length
      ? await this.facilityRepository.find({ where: { tenantId, id: In(facilityIds) }, select: { id: true, name: true } })
      : []
    const providerNames = new Map<string, string>(profiles.map(p => [p.userId, p.displayName]))
    const facilityNames = new Map<string, string>(facilities.map(f => [f.id, f.name]))

    await this.auditService.record({
      action: 'READ',
      resourceType: 'encounter',
      resourceId: null,
      tenantId,
      actorUserId: patient.userId,
      afterSummary: { patientId, via: 'portal', purpose: 'documents', count: encounters.length }
    })

    return encounters.map(e => ({
      id: e.id,
      openedAt: e.openedAt.toISOString(),
      closedAt: e.closedAt ? e.closedAt.toISOString() : null,
      status: e.status,
      reason: portalEncounterReason(e, sensitive),
      providerName: providerNames.get(e.providerUserId) ?? null,
      facilityName: facilityNames.get(e.facilityId) ?? null,
      documentCount: counts.get(e.id) ?? 0
    }))
  }
}
