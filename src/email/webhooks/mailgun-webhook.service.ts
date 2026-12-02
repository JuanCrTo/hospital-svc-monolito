import { HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { applyRlsContext } from '../../common/rls/rls-context.helper'
import { maskEmail, normalizeMessageId, suppressEmail, verifyMailgunSignature, WEBHOOK_MAX_AGE_SECONDS } from '../email-delivery'

interface MailgunEventData {
  event?: unknown
  severity?: unknown
  recipient?: unknown
  reason?: unknown
  message?: { headers?: { 'message-id'?: unknown } }
  'delivery-status'?: { code?: unknown; message?: unknown; description?: unknown }
}

export interface MailgunWebhookResult {
  event: string
  handled: boolean
}

/**
 * Webhooks de Mailgun (rebotes, quejas, bajas). Verifica la firma y la antigüedad, descarta tokens repetidos y:
 * - `failed` permanente: marca `failed` el envío (invitación o correo al paciente) por su `Message-Id` y suprime la dirección.
 * - `failed` temporal: Mailgun reintenta por su cuenta; solo se registra en el log.
 * - `complained`: suprime la dirección (queja = marcó spam). `unsubscribed`: suprime solo los avisos al paciente.
 * - `delivered` y otros: se aceptan (200) sin cambios.
 * Nunca registra la dirección en claro.
 */
@Injectable()
export class MailgunWebhookService {
  private readonly logger = new Logger(MailgunWebhookService.name)
  /** Tokens ya usados (anti-repetición dentro de la ventana de 15 min). En memoria: por instancia. */
  private readonly seenTokens = new Map<string, number>()

  constructor(private readonly dataSource: DataSource) {}

  async handle(body: unknown): Promise<MailgunWebhookResult> {
    const key = process.env.MAILGUN_WEBHOOK_SIGNING_KEY?.trim()
    if (!key) throw new HttpException('Mailgun webhook is not configured', HttpStatus.SERVICE_UNAVAILABLE)
    const payload = (body ?? {}) as { signature?: { timestamp?: unknown; token?: unknown; signature?: unknown }; 'event-data'?: MailgunEventData }
    const check = verifyMailgunSignature(key, payload.signature)
    if (check === 'invalid') throw new UnauthorizedException('Invalid webhook signature')
    if (check === 'stale') throw new UnauthorizedException('Webhook signature expired')
    if (!this.rememberToken(String(payload.signature?.token))) throw new UnauthorizedException('Webhook token already used')

    const data = payload['event-data'] ?? {}
    const event = typeof data.event === 'string' ? data.event : 'unknown'
    const recipient = typeof data.recipient === 'string' && data.recipient.includes('@') ? data.recipient : null
    const messageId = normalizeMessageId(data.message?.headers?.['message-id'])
    const status = data['delivery-status'] ?? {}
    const detail = [status.code, status.description || status.message, data.reason]
      .filter(v => (typeof v === 'string' && v) || typeof v === 'number')
      .join(' ')
      .slice(0, 250)
    const who = recipient ? maskEmail(recipient) : 'destinatario desconocido'

    if (event === 'failed' && data.severity === 'permanent') {
      const reason = `Bounced: ${detail || 'permanent failure'}`.slice(0, 300)
      await this.dataSource.transaction(async manager => {
        if (recipient) await suppressEmail(manager, recipient, 'bounce', detail || null)
        if (messageId) await this.markFailed(manager, messageId, reason)
      })
      this.logger.warn(`Rebote permanente de ${who}: dirección suprimida`)
      return { event, handled: true }
    }
    if (event === 'failed') {
      this.logger.log(`Fallo temporal de entrega a ${who} (Mailgun reintenta): ${detail}`)
      return { event, handled: false }
    }
    if (event === 'complained' || event === 'unsubscribed') {
      if (recipient) await suppressEmail(this.dataSource.manager, recipient, event === 'complained' ? 'complaint' : 'unsubscribe', event)
      this.logger.warn(`${event === 'complained' ? 'Queja (spam)' : 'Baja'} de ${who}: dirección suprimida`)
      return { event, handled: !!recipient }
    }
    return { event, handled: false }
  }

  /** Marca `failed` el envío con ese `Message-Id` (cualquier hospital: contexto de plataforma solo en esta transacción). */
  private async markFailed(manager: EntityManager, messageId: string, reason: string): Promise<void> {
    await applyRlsContext(manager, { isPlatform: true })
    await manager.query(
      `UPDATE "patient_email_dispatches" SET "status" = 'failed', "error" = $2, "updated_at" = now()
       WHERE "provider_message_id" = $1 AND "status" IN ('pending', 'sent')`,
      [messageId, reason]
    )
    await manager.query(
      `UPDATE "user_invitations" SET "email_status" = 'failed', "email_error" = $2, "email_updated_at" = now()
       WHERE "provider_message_id" = $1`,
      [messageId, reason]
    )
    await manager.query(
      `UPDATE "password_reset_tokens" SET "email_status" = 'failed', "email_error" = $2, "email_updated_at" = now()
       WHERE "provider_message_id" = $1`,
      [messageId, reason]
    )
  }

  /** false si el token ya se usó en la ventana; limpia los vencidos. */
  private rememberToken(token: string): boolean {
    const now = Date.now()
    for (const [t, exp] of this.seenTokens) if (exp < now) this.seenTokens.delete(t)
    if (this.seenTokens.has(token)) return false
    this.seenTokens.set(token, now + 2 * WEBHOOK_MAX_AGE_SECONDS * 1000)
    return true
  }
}
