import { PortalPaymentMethod } from '../../constants/billing.constants'

export interface GatewayChargeInput {
  tenantId: string
  invoiceId: string
  invoiceNumber: string
  amountCents: number
  currency: string
  method: PortalPaymentMethod
  /** Token de la tarjeta/PSE generado en el frontend por la pasarela (nunca datos crudos). */
  paymentToken: string
  /**
   * Clave de idempotencia (la misma del pago `pending`). La pasarela debe garantizar que dos cargos con la misma
   * clave producen UN solo cobro (todas las pasarelas reales lo soportan: Wompi, PayU, Mercado Pago...).
   */
  idempotencyKey: string
}

export interface GatewayChargeResult {
  approved: boolean
  transactionId: string
  failureReason?: string
}

/** Estado de un cargo consultado por su clave de idempotencia (conciliación de pagos sin respuesta). */
export interface GatewayChargeStatus {
  status: 'approved' | 'rejected' | 'not_found'
  transactionId?: string
  failureReason?: string
}
