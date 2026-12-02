import { InvoiceStatus, PaymentChannel, PaymentMethod } from '../constants/billing.constants'

export interface InvoiceFilters {
  patientId?: string
  status?: InvoiceStatus
  from?: string
  to?: string
  /** El portal nunca muestra borradores. */
  excludeDrafts?: boolean
  billTo?: 'patient' | 'payer'
}

export interface InvoiceLineInput {
  serviceCode: string
  description: string
  quantity: number
  unitPrice: number
  discount?: number
  taxRate?: number
}

/** Valores de una línea calculados en centavos para evitar errores de coma flotante. */
export interface ComputedLine {
  subtotalCents: number
  discountCents: number
  taxCents: number
  totalCents: number
}

export interface InvoiceTotals {
  subtotal: number
  discountTotal: number
  taxTotal: number
  total: number
}

export interface ApplyPaymentInput {
  tenantId: string
  invoiceId: string
  amount?: number
  method: PaymentMethod
  channel: PaymentChannel
  reference?: string | null
  paymentToken?: string | null
  receivedBy?: string | null
  /** Si se indica, la factura debe pertenecer a este paciente (portal). */
  patientId?: string
}

export interface BillingSummary {
  currency: string
  totalBilled: number
  totalPaid: number
  outstandingBalance: number
  overdueBalance: number
  openInvoices: number
}
