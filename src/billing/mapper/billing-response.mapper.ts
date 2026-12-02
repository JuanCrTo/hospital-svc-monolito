import { toIsoDate } from 'src/common/utils/date.util'
import { PAYABLE_INVOICE_STATUSES } from '../constants/billing.constants'
import { InvoiceLineResponseDto, InvoiceResponseDto } from '../dto/response/invoice-response.dto'
import { PaymentResponseDto } from '../dto/response/payment-response.dto'
import { Invoice } from '../model/invoice.entity'
import { InvoiceLine } from '../model/invoice-line.entity'
import { Payment } from '../model/payment.entity'

export function isInvoiceOverdue(invoice: Invoice, today = toIsoDate(new Date())): boolean {
  return PAYABLE_INVOICE_STATUSES.includes(invoice.status) && invoice.balance > 0 && invoice.dueDate !== null && invoice.dueDate < today
}

export function mapInvoiceLineToDto(line: InvoiceLine): InvoiceLineResponseDto {
  return {
    id: line.id,
    position: line.position,
    serviceCode: line.serviceCode,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discount: line.discount,
    taxRate: line.taxRate,
    taxAmount: line.taxAmount,
    total: line.total
  }
}

export function mapPaymentToDto(payment: Payment): PaymentResponseDto {
  return {
    id: payment.id,
    invoiceId: payment.invoiceId,
    receiptNumber: payment.receiptNumber,
    amount: payment.amount,
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    channel: payment.channel,
    reference: payment.reference,
    failureReason: payment.failureReason,
    paidAt: payment.paidAt,
    createdAt: payment.createdAt
  }
}

export function mapInvoiceToDto(invoice: Invoice): InvoiceResponseDto {
  return {
    id: invoice.id,
    number: invoice.number,
    patientId: invoice.patientId,
    facilityId: invoice.facilityId,
    status: invoice.status,
    currency: invoice.currency,
    subtotal: invoice.subtotal,
    discountTotal: invoice.discountTotal,
    taxTotal: invoice.taxTotal,
    total: invoice.total,
    amountPaid: invoice.amountPaid,
    creditedTotal: invoice.creditedTotal ?? 0,
    balance: invoice.balance,
    isOverdue: isInvoiceOverdue(invoice),
    appointmentId: invoice.appointmentId,
    insuranceCoverageId: invoice.insuranceCoverageId,
    billTo: invoice.billTo,
    payerId: invoice.payerId,
    accountGroupId: invoice.accountGroupId,
    notes: invoice.notes,
    issuedAt: invoice.issuedAt,
    dueDate: invoice.dueDate,
    paidAt: invoice.paidAt,
    voidedAt: invoice.voidedAt,
    voidReason: invoice.voidReason,
    createdAt: invoice.createdAt,
    lines: Array.isArray(invoice.lines) ? [...invoice.lines].sort((a, b) => a.position - b.position).map(mapInvoiceLineToDto) : undefined,
    payments: Array.isArray(invoice.payments)
      ? [...invoice.payments].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(mapPaymentToDto)
      : undefined
  }
}
