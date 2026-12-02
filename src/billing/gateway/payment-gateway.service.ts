import { GatewayChargeInput, GatewayChargeResult, GatewayChargeStatus } from './interfaces/payment-gateway.interface'

/**
 * Puerto de la pasarela de pagos. Para producción, implementar un adaptador (Wompi, PayU,
 * Mercado Pago, etc.) y registrarlo en BillingModule en lugar del simulado.
 * Requisitos del adaptador: `charge` idempotente por `idempotencyKey` y `getChargeStatus` para conciliar.
 */
export abstract class PaymentGatewayService {
  abstract charge(input: GatewayChargeInput): Promise<GatewayChargeResult>
  abstract getChargeStatus(idempotencyKey: string): Promise<GatewayChargeStatus>
}
