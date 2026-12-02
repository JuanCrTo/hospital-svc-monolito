import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { FileStorageService } from 'src/common/storage/file-storage.service'
import { FileDownload, UploadedFileLike } from 'src/common/storage/interfaces/file-storage.interface'
import { assertAllowedFile, DEFAULT_MAX_DOCUMENT_BYTES } from 'src/common/storage/utils/file.util'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { isPortalVisibleDocument, loadSensitiveEncounterIds } from 'src/clinical/confidentiality/clinical-confidentiality'
import { Attachment } from 'src/order/model/attachment.entity'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { BILLING_SUPPORT_CATEGORIES, GENERAL_DOCUMENT_CATEGORIES, PATIENT_DOCUMENT_MAX_SIZE_ENV } from './constants/patient-document.constants'
import { PatientDocumentFilters, PatientDocumentListOptions, UploadPatientDocumentInput } from './interfaces/patient-document.interface'
import { resolveBillingReference } from './utils/billing-support.util'
import { PatientDocument } from './model/patient-document.entity'
import { ClinicalDocumentResponseDto, PatientDocumentResponseDto } from './dto/response/patient-document-response.dto'
import { mapClinicalDocumentToDto, mapPatientDocumentToDto } from './mapper/patient-document-response.mapper'
import { PatientDocumentNotifierService } from './services/patient-document-notifier.service'

@Injectable()
export class PatientDocumentService {
  constructor(
    @InjectRepository(PatientDocument)
    private readonly documentRepository: Repository<PatientDocument>,
    @InjectRepository(Encounter)
    private readonly encounterRepository: Repository<Encounter>,
    @InjectRepository(Attachment)
    private readonly attachmentRepository: Repository<Attachment>,
    private readonly storage: FileStorageService,
    private readonly portalPatientService: PortalPatientService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    private readonly documentNotifier: PatientDocumentNotifierService
  ) {}

  async upload(input: UploadPatientDocumentInput, file: UploadedFileLike): Promise<PatientDocumentResponseDto> {
    assertAllowedFile(file, this.maxBytes())
    await this.portalPatientService.assertPatientExists(input.patientId, input.tenantId)
    // El soporte solo se liga a un encuentro del MISMO paciente y hospital.
    if (input.encounterId) {
      const encounter = await this.encounterRepository.findOne({
        where: { id: input.encounterId, tenantId: input.tenantId, patientId: input.patientId }
      })
      if (!encounter) throw new NotFoundException('Encounter not found for this patient')
    }
    // Soportes de facturación: factura / glosa / autorización del MISMO paciente y hospital.
    const billingReference = await resolveBillingReference(this.documentRepository.manager, input)

    const saved = await this.storage.storeAndPersist(
      {
        buffer: file.buffer,
        originalName: file.originalname,
        folder: `hospital/${input.tenantId}/patients/${input.patientId}/documents`,
        tags: ['patient-document', input.category]
      },
      stored =>
        this.auditService.audited(
          manager =>
            manager.withRepository(this.documentRepository).save(
              this.documentRepository.create({
                tenantId: input.tenantId,
                patientId: input.patientId,
                encounterId: input.encounterId ?? null,
                ...billingReference,
                category: input.category,
                title: input.title,
                description: input.description ?? null,
                source: input.source,
                originalName: file.originalname,
                mimeType: file.mimetype,
                sizeBytes: stored.sizeBytes,
                checksumSha256: stored.checksumSha256,
                publicId: stored.publicId,
                resourceType: stored.resourceType,
                format: stored.format,
                uploadedBy: input.uploadedBy
              })
            ),
          saved => ({
            action: 'CREATE',
            resourceType: 'patient_document',
            resourceId: saved.id,
            tenantId: input.tenantId,
            afterSummary: {
              patientId: input.patientId,
              encounterId: saved.encounterId,
              invoiceId: saved.invoiceId,
              glosaId: saved.glosaId,
              serviceAuthorizationId: saved.serviceAuthorizationId,
              category: saved.category,
              source: saved.source,
              sizeBytes: saved.sizeBytes
            }
          })
        )
    )
    const dto = mapPatientDocumentToDto(saved)
    // Aviso en el portal solo cuando el documento lo carga el hospital (best-effort) y el paciente lo puede ver: el de
    // una atención confidencial no se avisa (el título lo delataría y el portal no lo entrega).
    const sensitive = saved.encounterId ? await loadSensitiveEncounterIds(this.documentRepository.manager, input.tenantId, input.patientId) : new Set<string>()
    if (isPortalVisibleDocument(saved, sensitive)) await this.documentNotifier.notifyStaffUpload(input.tenantId, dto)
    return dto
  }

  /**
   * Por defecto (expediente del personal y portal) excluye los soportes de facturación; con `billingSupports` lista solo
   * soportes de las categorías permitidas, filtrados por su factura, glosa o autorización.
   */
  async list(
    tenantId: string,
    patientId: string,
    filters: PatientDocumentFilters = {},
    options: PatientDocumentListOptions = {}
  ): Promise<PatientDocumentResponseDto[]> {
    const scope = options.billingSupports ? (options.allowedCategories ?? BILLING_SUPPORT_CATEGORIES) : GENERAL_DOCUMENT_CATEGORIES
    const categories = filters.category ? scope.filter(category => category === filters.category) : scope
    if (categories.length === 0) return []
    const documents = await this.documentRepository.find({
      where: {
        tenantId,
        patientId,
        deletedAt: IsNull(),
        category: In([...categories]),
        ...(filters.encounterId ? { encounterId: filters.encounterId } : {}),
        ...(options.billingSupports && filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
        ...(options.billingSupports && filters.glosaId ? { glosaId: filters.glosaId } : {}),
        ...(options.billingSupports && filters.serviceAuthorizationId ? { serviceAuthorizationId: filters.serviceAuthorizationId } : {})
      },
      order: { createdAt: 'DESC' }
    })
    if (!options.portal) return documents.map(mapPatientDocumentToDto)
    const sensitive = await loadSensitiveEncounterIds(this.documentRepository.manager, tenantId, patientId)
    return documents.filter(d => isPortalVisibleDocument(d, sensitive)).map(mapPatientDocumentToDto)
  }

  /** `billingSupports`: solo la ruta de soportes de facturación; las demás (personal y portal) nunca alcanzan esas categorías. */
  async download(id: string, tenantId: string, patientId: string, billingSupports = false, portal = false): Promise<FileDownload> {
    const document = await this.getOrFail(id, tenantId, patientId, billingSupports)
    if (portal) {
      // Igual que en el listado: lo oculto responde 404, sin revelar que existe.
      const sensitive = await loadSensitiveEncounterIds(this.documentRepository.manager, tenantId, patientId)
      if (!isPortalVisibleDocument(document, sensitive)) throw new NotFoundException('Document not found')
    }
    const stream = await this.storage.openDownload(document.publicId, document.format, document.resourceType)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'patient_document',
      resourceId: document.id,
      tenantId,
      afterSummary: { patientId, downloaded: true }
    })
    return { stream, fileName: document.originalName, mimeType: document.mimeType }
  }

  /** El paciente solo puede retirar los documentos que él mismo cargó. */
  async removeOwn(id: string, tenantId: string, patientId: string, actorUserId: string): Promise<void> {
    const document = await this.getOrFail(id, tenantId, patientId)
    if (document.source !== 'patient') throw new ForbiddenException('Only documents uploaded by the patient can be removed')
    document.deletedAt = new Date()
    document.deletedBy = actorUserId
    await this.auditService.audited(
      manager => manager.withRepository(this.documentRepository).save(document),
      () => ({ action: 'DELETE', resourceType: 'patient_document', resourceId: id, tenantId, afterSummary: { patientId } })
    )
  }

  /**
   * El personal anula un documento cargado por error (propio o del paciente): deja de verse en la ficha y en el portal,
   * pero el archivo y el registro se conservan con quién, cuándo y por qué. No se anula el consentimiento que respalda un procedimiento.
   */
  async voidByStaff(id: string, tenantId: string, patientId: string, actorUserId: string, reason: string, billingSupports = false): Promise<void> {
    const document = await this.getOrFail(id, tenantId, patientId, billingSupports)
    const [{ count }] = await this.documentRepository.manager.query(
      'SELECT count(*)::int AS count FROM "procedures" WHERE "consent_document_id" = $1',
      [id]
    )
    if (count > 0) throw new ConflictException('Document is the consent of a procedure and cannot be voided')
    document.deletedAt = new Date()
    document.deletedBy = actorUserId
    document.voidReason = reason.trim()
    await this.auditService.audited(
      manager => manager.withRepository(this.documentRepository).save(document),
      () => ({
        action: 'DELETE',
        resourceType: 'patient_document',
        resourceId: id,
        tenantId,
        afterSummary: {
          patientId,
          encounterId: document.encounterId,
          category: document.category,
          source: document.source,
          voided: true,
          reason: document.voidReason
        }
      })
    )
  }

  /** Adjuntos de las órdenes clínicas del paciente (resultados, imágenes, soportes). */
  async listClinical(tenantId: string, patientId: string): Promise<ClinicalDocumentResponseDto[]> {
    const rows = await this.attachmentRepository
      .createQueryBuilder('attachment')
      .innerJoinAndSelect('attachment.order', 'order')
      .where('attachment.tenant_id = :tenantId', { tenantId })
      .andWhere('order.patient_id = :patientId', { patientId })
      .andWhere("order.status <> 'cancelled'")
      .orderBy('attachment.created_at', 'DESC')
      .getMany()
    // Adjuntos de órdenes de una atención confidencial no salen por el portal.
    const sensitive = await loadSensitiveEncounterIds(this.attachmentRepository.manager, tenantId, patientId)
    const attachments = rows.filter(a => !sensitive.has(a.order.encounterId))
    await this.auditService.record({
      action: 'READ',
      resourceType: 'attachment',
      tenantId,
      afterSummary: { patientId, count: attachments.length, via: 'portal' }
    })
    return attachments.map(mapClinicalDocumentToDto)
  }

  async downloadClinical(attachmentId: string, tenantId: string, patientId: string): Promise<FileDownload> {
    const attachment = await this.attachmentRepository
      .createQueryBuilder('attachment')
      .innerJoinAndSelect('attachment.order', 'order')
      .where('attachment.id = :attachmentId', { attachmentId })
      .andWhere('attachment.tenant_id = :tenantId', { tenantId })
      .andWhere('order.patient_id = :patientId', { patientId })
      .andWhere("order.status <> 'cancelled'")
      .getOne()
    if (!attachment) throw new NotFoundException('Document not found')
    const sensitive = await loadSensitiveEncounterIds(this.attachmentRepository.manager, tenantId, patientId)
    if (sensitive.has(attachment.order.encounterId)) throw new NotFoundException('Document not found')

    const stream = await this.storage.openDownload(attachment.publicId, attachment.format, attachment.resourceType)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'attachment',
      resourceId: attachment.id,
      tenantId,
      afterSummary: { patientId, downloaded: true, via: 'portal' }
    })
    return { stream, fileName: attachment.originalName, mimeType: attachment.mimeType }
  }

  /** Los soportes de facturación solo se alcanzan por su propia ruta (con permiso de módulo); el resto, por las generales. */
  private async getOrFail(id: string, tenantId: string, patientId: string, billingSupports = false): Promise<PatientDocument> {
    const category = In([...(billingSupports ? BILLING_SUPPORT_CATEGORIES : GENERAL_DOCUMENT_CATEGORIES)])
    const document = await this.documentRepository.findOne({ where: { id, tenantId, patientId, deletedAt: IsNull(), category } })
    if (!document) throw new NotFoundException('Document not found')
    return document
  }

  private maxBytes(): number {
    const configured = Number(this.configService.get<string>(PATIENT_DOCUMENT_MAX_SIZE_ENV))
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_DOCUMENT_BYTES
  }
}
