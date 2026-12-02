import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { isBillingSupportCategory } from '../constants/patient-document.constants'
import { UploadPatientDocumentInput } from '../interfaces/patient-document.interface'

export interface BillingReference {
  invoiceId: string | null
  glosaId: string | null
  serviceAuthorizationId: string | null
}

const NO_REFERENCE: BillingReference = { invoiceId: null, glosaId: null, serviceAuthorizationId: null }

/**
 * Valida la referencia de un soporte de facturación: la categoría exige su recurso y este debe ser del MISMO paciente y
 * hospital (404 si no). La respuesta a glosa guarda además la factura glosada. Los documentos del expediente general no
 * llevan referencia, y el paciente no carga soportes de facturación.
 */
export async function resolveBillingReference(manager: EntityManager, input: UploadPatientDocumentInput): Promise<BillingReference> {
  const { tenantId, patientId } = input
  if (!isBillingSupportCategory(input.category)) {
    if (input.invoiceId || input.glosaId || input.serviceAuthorizationId) {
      throw new BadRequestException('Only billing supports can reference an invoice, glosa or authorization')
    }
    return NO_REFERENCE
  }
  if (input.source !== 'staff') throw new ForbiddenException('Billing supports can only be uploaded by staff')
  if (input.encounterId) throw new BadRequestException('Billing supports cannot be linked to an encounter')

  const only = (field: keyof BillingReference) => {
    const others = (['invoiceId', 'glosaId', 'serviceAuthorizationId'] as const).filter(key => key !== field && input[key])
    if (!input[field]) throw new BadRequestException(`${field} is required for category ${input.category}`)
    if (others.length > 0) throw new BadRequestException(`${others.join(', ')} not allowed for category ${input.category}`)
    return input[field] as string
  }

  switch (input.category) {
    case 'invoice_support': {
      const invoiceId = only('invoiceId')
      const rows = await manager.query('SELECT 1 FROM "invoices" WHERE "id" = $1 AND "tenant_id" = $2 AND "patient_id" = $3', [
        invoiceId,
        tenantId,
        patientId
      ])
      if (rows.length === 0) throw new NotFoundException('Invoice not found for this patient')
      return { ...NO_REFERENCE, invoiceId }
    }
    case 'claim_response': {
      const glosaId = only('glosaId')
      const [row]: Array<{ invoice_id: string }> = await manager.query(
        `SELECT g."invoice_id" FROM "claim_glosas" g JOIN "invoices" i ON i."id" = g."invoice_id" AND i."tenant_id" = g."tenant_id"
          WHERE g."id" = $1 AND g."tenant_id" = $2 AND i."patient_id" = $3`,
        [glosaId, tenantId, patientId]
      )
      if (!row) throw new NotFoundException('Glosa not found for this patient')
      return { ...NO_REFERENCE, glosaId, invoiceId: row.invoice_id }
    }
    default: {
      const serviceAuthorizationId = only('serviceAuthorizationId')
      const rows = await manager.query('SELECT 1 FROM "service_authorizations" WHERE "id" = $1 AND "tenant_id" = $2 AND "patient_id" = $3', [
        serviceAuthorizationId,
        tenantId,
        patientId
      ])
      if (rows.length === 0) throw new NotFoundException('Authorization not found for this patient')
      return { ...NO_REFERENCE, serviceAuthorizationId }
    }
  }
}
