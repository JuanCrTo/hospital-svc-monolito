import { CollectionActionResponseDto } from '../dto/response/collection-action-response.dto'
import { PaymentAgreementInstallmentResponseDto, PaymentAgreementResponseDto } from '../dto/response/payment-agreement-response.dto'
import { CollectionAction } from '../model/collection-action.entity'
import { PaymentAgreementInstallment } from '../model/payment-agreement-installment.entity'
import { PaymentAgreement } from '../model/payment-agreement.entity'
import { daysBetween, fromCents, toCents } from '../utils/installment.util'

export function mapCollectionActionToDto(action: CollectionAction): CollectionActionResponseDto {
  return {
    id: action.id,
    debtorType: action.debtorType,
    debtorId: action.debtorType === 'payer' ? action.payerId : action.patientId,
    invoiceId: action.invoiceId,
    agreementId: action.agreementId,
    type: action.type,
    result: action.result,
    notes: action.notes,
    contactName: action.contactName,
    performedAt: action.performedAt,
    nextContactDate: action.nextContactDate,
    responsibleUserId: action.responsibleUserId,
    createdBy: action.createdBy,
    createdAt: action.createdAt
  }
}

export function mapInstallmentToDto(installment: PaymentAgreementInstallment, today: string): PaymentAgreementInstallmentResponseDto {
  const late = installment.status === 'pending' ? Math.max(0, daysBetween(installment.dueDate, today)) : 0
  return {
    id: installment.id,
    number: installment.number,
    dueDate: installment.dueDate,
    amount: installment.amount,
    status: installment.status,
    overdue: late > 0,
    daysOverdue: late,
    paymentId: installment.paymentId,
    paidAt: installment.paidAt
  }
}

export function mapAgreementToDto(agreement: PaymentAgreement, today: string): PaymentAgreementResponseDto {
  const installments = [...(agreement.installments ?? [])].sort((a, b) => a.number - b.number)
  const paidCents = installments.filter(i => i.status === 'paid').reduce((acc, i) => acc + toCents(i.amount), 0)
  const totalCents = toCents(agreement.totalAmount)
  return {
    id: agreement.id,
    number: agreement.number,
    debtorType: agreement.debtorType,
    debtorId: agreement.debtorType === 'payer' ? agreement.payerId : agreement.patientId,
    status: agreement.status,
    totalAmount: agreement.totalAmount,
    paidAmount: fromCents(paidCents),
    pendingAmount: fromCents(totalCents - paidCents),
    installmentsCount: agreement.installmentsCount,
    frequency: agreement.frequency,
    firstDueDate: agreement.firstDueDate,
    notes: agreement.notes,
    defaultedAt: agreement.defaultedAt,
    fulfilledAt: agreement.fulfilledAt,
    cancelledAt: agreement.cancelledAt,
    cancelReason: agreement.cancelReason,
    createdBy: agreement.createdBy,
    createdAt: agreement.createdAt,
    invoices: (agreement.invoices ?? []).map(item => ({
      invoiceId: item.invoiceId,
      invoiceNumber: item.invoice?.number ?? null,
      balanceAtAgreement: item.balanceAtAgreement
    })),
    installments: installments.map(i => mapInstallmentToDto(i, today))
  }
}
