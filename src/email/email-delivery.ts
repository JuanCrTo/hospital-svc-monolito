import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { EntityManager } from 'typeorm'

/**
 * Utilidades de entrega de correo: clasificación de errores del proveedor, espera entre reintentos, verificación de la
 * firma de los webhooks de Mailgun y lista de supresión (direcciones a las que no se vuelve a enviar).
 */

/** Oculta la dirección en los logs (dato personal): `j***@dominio.com`. */
export const maskEmail = (email: string): string => email.replace(/^(.).*(@.*)$/, '$1***$2')

/** Error que no se arregla reintentando (mensaje mal formado, plantilla inexistente, destinatario prohibido…). */
export class PermanentEmailError extends Error {}

export interface EmailErrorClass {
  transient: boolean
  reason: string
}

/**
 * Transitorio (se reintenta): red caída o tiempo agotado, 5xx, 429 (límite) y 408. Permanente: el resto de 4xx
 * (400 parámetros/plantilla/sandbox, 401/403 credenciales o dominio, 404 dominio), y nuestros `PermanentEmailError`.
 * mailgun.js convierte los errores de red en `{ status: 400, message: 'ECONNREFUSED' }` (código de Node como mensaje),
 * por eso un 400 cuyo mensaje es un código `E…`/`ERR_…` se trata como red.
 */
export function classifyEmailError(error: unknown): EmailErrorClass {
  const e = error as { status?: unknown; message?: unknown; details?: unknown; code?: unknown } | null
  const message = typeof e?.message === 'string' ? e.message : String(error)
  const details = typeof e?.details === 'string' && e.details ? e.details : ''
  const reason = (details || message || 'Unknown error').slice(0, 300)
  if (error instanceof PermanentEmailError) return { transient: false, reason }
  const networkCode = /^(E[A-Z]{3,}|ERR_[A-Z_]+)$/
  if ((typeof e?.code === 'string' && networkCode.test(e.code)) || networkCode.test(message)) return { transient: true, reason }
  const status = typeof e?.status === 'number' ? e.status : Number(e?.status)
  if (!Number.isFinite(status) || status <= 0) return { transient: true, reason }
  if (status >= 500 || status === 429 || status === 408) return { transient: true, reason }
  return { transient: false, reason }
}

/** Espera antes del intento `attempt + 1` (attempt ≥ 1): base · 2^(attempt−1), con tope. */
export const retryDelayMs = (attempt: number, baseMs: number, maxMs: number): number =>
  Math.min(maxMs, Math.round(baseMs * 2 ** Math.max(0, attempt - 1)))

/** Ventana de validez de la firma del webhook (Mailgun recomienda rechazar más de 15 minutos). */
export const WEBHOOK_MAX_AGE_SECONDS = 15 * 60

export type SignatureCheck = 'ok' | 'invalid' | 'stale'

/** Firma de Mailgun: HMAC-SHA256(signing key, timestamp + token) en hexadecimal; comparación en tiempo constante. */
export function verifyMailgunSignature(
  signingKey: string,
  sig: { timestamp?: unknown; token?: unknown; signature?: unknown } | null | undefined,
  nowSeconds = Math.floor(Date.now() / 1000)
): SignatureCheck {
  const timestamp = typeof sig?.timestamp === 'string' || typeof sig?.timestamp === 'number' ? String(sig.timestamp) : ''
  const token = typeof sig?.token === 'string' ? sig.token : ''
  const signature = typeof sig?.signature === 'string' ? sig.signature : ''
  if (!signingKey || !/^\d{1,12}$/.test(timestamp) || !token || token.length > 200 || !/^[0-9a-f]{64}$/i.test(signature)) return 'invalid'
  const expected = createHmac('sha256', signingKey)
    .update(timestamp + token)
    .digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return 'invalid'
  if (Math.abs(nowSeconds - Number(timestamp)) > WEBHOOK_MAX_AGE_SECONDS) return 'stale'
  return 'ok'
}

/** `Message-Id` sin `<>` ni espacios, para comparar lo que devuelve el envío con lo que trae el webhook. */
export const normalizeMessageId = (id: unknown): string | null => {
  if (typeof id !== 'string') return null
  const v = id.trim().replace(/^<|>$/g, '').trim()
  return v && v.length <= 255 ? v : null
}

/** Huella de la dirección para la lista de supresión (no se guarda el correo en claro). */
export const emailHash = (email: string): string => createHash('sha256').update(email.trim().toLowerCase()).digest('hex')

export type SuppressionReason = 'bounce' | 'complaint' | 'unsubscribe'

/**
 * ¿Está suprimida la dirección para este tipo de correo? Rebote y queja bloquean todo; la baja (`unsubscribe`) solo los
 * avisos al paciente (no bloquea restablecer contraseña ni invitaciones, que la persona pidió).
 */
export async function findSuppression(manager: EntityManager, email: string, patientNotification: boolean): Promise<SuppressionReason | null> {
  const rows: { reason: SuppressionReason }[] = await manager.query('SELECT "reason" FROM "email_suppressions" WHERE "email_hash" = $1', [
    emailHash(email)
  ])
  const reason = rows[0]?.reason
  if (!reason) return null
  return reason === 'unsubscribe' && !patientNotification ? null : reason
}

/** Agrega o refuerza la supresión. Una queja o rebote nunca se rebaja a baja voluntaria. */
export async function suppressEmail(manager: EntityManager, email: string, reason: SuppressionReason, detail: string | null): Promise<void> {
  await manager.query(
    `INSERT INTO "email_suppressions" ("email_hash", "reason", "detail") VALUES ($1, $2, $3)
     ON CONFLICT ("email_hash") DO UPDATE SET
       "reason" = CASE WHEN "email_suppressions"."reason" = 'unsubscribe' THEN EXCLUDED."reason" ELSE "email_suppressions"."reason" END,
       "detail" = EXCLUDED."detail", "events" = "email_suppressions"."events" + 1, "updated_at" = now()`,
    [emailHash(email), reason, detail ? detail.slice(0, 300) : null]
  )
}
