import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { PaymentGatewayService } from './payment-gateway.service'
import { GatewayChargeInput, GatewayChargeResult, GatewayChargeStatus } from './interfaces/payment-gateway.interface'

/** Token de prueba que fuerza un rechazo, útil para probar el flujo del frontend. */
export const SIMULATED_DECLINED_TOKEN = 'tok_declined'
/** Token de prueba: la pasarela COBRA pero la respuesta se pierde (timeout). La conciliación debe recuperarlo. */
export const SIMULATED_TIMEOUT_TOKEN = 'tok_timeout'

/**
 * Pasarela simulada con las garantías de una real: idempotente por clave (un mismo cargo nunca se cobra dos veces)
 * y consultable por clave para conciliar. Guarda los cargos en memoria (solo desarrollo/pruebas).
 */
@Injectable()
export class SimulatedPaymentGatewayService extends PaymentGatewayService {
  private readonly logger = new Logger(SimulatedPaymentGatewayService.name)
  private readonly charges = new Map<string, GatewayChargeResult>()

  async charge(input: GatewayChargeInput): Promise<GatewayChargeResult> {
    const previous = this.charges.get(input.idempotencyKey)
    if (previous) return previous

    const transactionId = `SIM-${randomUUID()}`
    const result: GatewayChargeResult =
      input.paymentToken === SIMULATED_DECLINED_TOKEN
        ? { approved: false, transactionId, failureReason: 'Transacción rechazada por la entidad financiera (simulada)' }
        : { approved: true, transactionId }
    this.charges.set(input.idempotencyKey, result)
    this.logger.log(`Simulated charge ${transactionId} (${result.approved ? 'approved' : 'declined'}) for invoice ${input.invoiceNumber}`)

    if (input.paymentToken === SIMULATED_TIMEOUT_TOKEN) throw new Error('Payment gateway timeout (simulated: the charge WAS made)')
    return result
  }

  async getChargeStatus(idempotencyKey: string): Promise<GatewayChargeStatus> {
    const charge = this.charges.get(idempotencyKey)
    if (!charge) return { status: 'not_found' }
    return { status: charge.approved ? 'approved' : 'rejected', transactionId: charge.transactionId, failureReason: charge.failureReason }
  }
}
