import { Attachment } from 'src/order/model/attachment.entity'
import { ClinicalDocumentResponseDto, PatientDocumentResponseDto } from '../dto/response/patient-document-response.dto'
import { PatientDocument } from '../model/patient-document.entity'

export function mapPatientDocumentToDto(document: PatientDocument): PatientDocumentResponseDto {
  return {
    id: document.id,
    patientId: document.patientId,
    encounterId: document.encounterId,
    invoiceId: document.invoiceId ?? null,
    glosaId: document.glosaId ?? null,
    serviceAuthorizationId: document.serviceAuthorizationId ?? null,
    category: document.category,
    title: document.title,
    description: document.description,
    source: document.source,
    originalName: document.originalName,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    createdAt: document.createdAt
  }
}

/** Requiere la relación `order` cargada. */
export function mapClinicalDocumentToDto(attachment: Attachment): ClinicalDocumentResponseDto {
  return {
    id: attachment.id,
    orderId: attachment.orderId,
    orderName: attachment.order?.name,
    orderType: attachment.order?.orderType,
    category: attachment.category,
    originalName: attachment.originalName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    createdAt: attachment.createdAt
  }
}
