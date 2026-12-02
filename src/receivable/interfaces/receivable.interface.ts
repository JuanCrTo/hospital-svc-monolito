import { DebtorType } from '../constants/receivable.constants'

/** Actor del área de cartera. */
export interface ReceivableActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface ReceivableFilters {
  asOf?: string
  payerId?: string
  facilityId?: string
}

/** Fila cruda de factura abierta (SQL de aging). */
export interface OpenInvoiceRow {
  id: string
  number: string | null
  facility_id: string
  patient_id: string
  patient_name: string
  patient_identification: string
  payer_id: string | null
  payer_name: string | null
  payer_nit: string | null
  total: string
  paid_as_of: string
  balance_as_of: string
  issued_at: Date
  due_date: string
  days_overdue: number
}

/** Factura abierta ya normalizada a centavos. */
export interface OpenInvoice {
  id: string
  number: string | null
  facilityId: string
  patientId: string
  patientName: string
  patientIdentification: string
  debtorType: DebtorType
  debtorId: string
  debtorName: string
  debtorDocument: string | null
  totalCents: number
  paidCents: number
  balanceCents: number
  issuedAt: Date
  dueDate: string
  daysOverdue: number
}

export interface InstallmentPlanItem {
  number: number
  dueDate: string
  amountCents: number
}
