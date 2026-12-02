import { isBillingSupportCategory } from '../constants/patient-document.constants'
import { Injectable } from '@nestjs/common'
import { NotificationService } from 'src/notification/notification.service'
import { PatientDocumentResponseDto } from '../dto/response/patient-document-response.dto'

/** Aviso en el portal cuando el hospital carga un documento al paciente (no se notifica lo que sube el propio paciente). */
@Injectable()
export class PatientDocumentNotifierService {
  constructor(private readonly notificationService: NotificationService) {}

  async notifyStaffUpload(tenantId: string, document: PatientDocumentResponseDto): Promise<void> {
    // El paciente no ve los soportes de facturación: avisarle de algo que no puede abrir solo confunde.
    if (document.source !== 'staff' || isBillingSupportCategory(document.category)) return
    await this.notificationService.notifyPatientSafely({
      tenantId,
      patientId: document.patientId,
      type: 'document',
      title: 'Nuevo documento disponible',
      body: `El hospital cargó «${document.title}» en tus documentos.`,
      link: '/portal/documents',
      resourceType: 'patient_document',
      resourceId: document.id,
      data: { category: document.category, encounterId: document.encounterId }
    })
  }
}
