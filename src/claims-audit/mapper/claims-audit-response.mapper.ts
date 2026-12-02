import { toIsoDate } from '../../common/utils/date.util'
import { GLOSA_CONCEPTS } from '../constants/claims-audit.constants'
import { ClaimFilingInvoiceResponseDto, ClaimFilingResponseDto } from '../dto/response/claim-filing-response.dto'
import { GlosaEventResponseDto, GlosaResponseDto } from '../dto/response/claim-glosa-response.dto'
import { ClaimFiling } from '../model/claim-filing.entity'
import { ClaimFilingInvoice } from '../model/claim-filing-invoice.entity'
import { ClaimGlosa } from '../model/claim-glosa.entity'
import { ClaimGlosaEvent } from '../model/claim-glosa-event.entity'

export function mapFilingInvoiceToDto(item: ClaimFilingInvoice): ClaimFilingInvoiceResponseDto {
  return { id: item.id, invoiceId: item.invoiceId, invoiceNumber: item.invoiceNumber, amount: item.amount, active: item.active }
}

export function mapFilingToDto(filing: ClaimFiling): ClaimFilingResponseDto {
  return {
    id: filing.id,
    number: filing.number,
    payerId: filing.payerId,
    payerName: filing.payer?.name ?? null,
    status: filing.status,
    totalAmount: filing.totalAmount,
    filingDate: filing.filingDate,
    payerFilingNumber: filing.payerFilingNumber,
    glosaDeadline: filing.glosaDeadline,
    notes: filing.notes,
    returnReason: filing.returnReason,
    auditStartedAt: filing.auditStartedAt,
    approvedAt: filing.approvedAt,
    returnedAt: filing.returnedAt,
    closedAt: filing.closedAt,
    createdAt: filing.createdAt,
    invoices: (filing.invoices ?? []).map(mapFilingInvoiceToDto)
  }
}

export function mapGlosaEventToDto(event: ClaimGlosaEvent): GlosaEventResponseDto {
  return {
    id: event.id,
    eventType: event.eventType,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    amount: event.amount,
    notes: event.notes,
    data: event.data,
    actorId: event.actorId,
    createdAt: event.createdAt
  }
}

export function mapGlosaToDto(glosa: ClaimGlosa, now = new Date()): GlosaResponseDto {
  const dto: GlosaResponseDto = {
    id: glosa.id,
    filingId: glosa.filingId,
    invoiceId: glosa.invoiceId,
    invoiceLineId: glosa.invoiceLineId,
    conceptCode: glosa.conceptCode,
    conceptName: GLOSA_CONCEPTS[glosa.conceptCode] ?? 'Desconocido',
    specificCode: glosa.specificCode,
    amount: glosa.amount,
    payerObservation: glosa.payerObservation,
    status: glosa.status,
    notifiedAt: glosa.notifiedAt,
    responseDeadline: glosa.responseDeadline,
    overdue: glosa.status === 'abierta' && glosa.responseDeadline < toIsoDate(now),
    extemporaneous: glosa.extemporaneous,
    responseCode: glosa.responseCode,
    acceptedAmount: glosa.acceptedAmount,
    rejectedAmount: glosa.rejectedAmount,
    responseJustification: glosa.responseJustification,
    responseSupports: glosa.responseSupports,
    respondedAt: glosa.respondedAt,
    decisionNotes: glosa.decisionNotes,
    decidedAt: glosa.decidedAt,
    conciliationRecognizedAmount: glosa.conciliationRecognizedAmount,
    conciliationAcceptedAmount: glosa.conciliationAcceptedAmount,
    conciliationMinutes: glosa.conciliationMinutes,
    conciliatedAt: glosa.conciliatedAt,
    closedAt: glosa.closedAt,
    createdAt: glosa.createdAt
  }
  if (glosa.events) {
    dto.events = [...glosa.events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(mapGlosaEventToDto)
  }
  return dto
}
