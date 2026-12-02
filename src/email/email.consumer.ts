import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
// CommonJS sin `default` (el proyecto no usa esModuleInterop).
import FormData = require('form-data')
import Mailgun from 'mailgun.js'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { applyRlsContext } from '../common/rls/rls-context.helper'
import { UserInvitation } from '../iam/model/user-invitation.entity'
import { RabbitMQService } from '../rabbitmq/rabbitmq.service'
import { ConsumeMessage } from 'amqplib'
import { classifyEmailError, findSuppression, maskEmail, normalizeMessageId, PermanentEmailError, retryDelayMs } from './email-delivery'
import {
  AppointmentConfirmationEmailData,
  AppointmentReminderEmailData,
  ForgotPasswordEmailData,
  InvitationEmailData,
  NewResultEmailData,
  PatientEmailBase,
  WelcomeEmailData
} from './interfaces/email.interface'
import { confirmationCopy } from './patient-email.copy'

type MailgunClient = ReturnType<InstanceType<typeof Mailgun>['client']>

/** Correo saliente con plantillas de Mailgun (las plantillas `forgot-password`, `welcome` e `invitation` se crean en Mailgun). */
interface TemplateEmail {
  to: string
  subject: string
  template: string
  variables: Record<string, string>
  /** Invitación a la que se le registra el resultado del envío. */
  invitationId?: string
  /** Token de restablecimiento (`password_reset_tokens`) al que se le registra el resultado (auditoría/soporte interno). */
  resetTokenId?: string
  /** Envío al paciente (`patient_email_dispatches`) al que se le registra el resultado, con su hospital (RLS). */
  dispatch?: { id: string; tenantId: string }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DEFAULT_FROM = 'HospitalYellow <no-reply@hospitalyellow.com>'

/** Cabecera AMQP con el número de intento ya hecho (1 = el primero falló). */
const ATTEMPT_HEADER = 'x-email-attempt'

const intEnv = (name: string, fallback: number, min: number): number => {
  const v = Number(process.env[name])
  return Number.isInteger(v) && v >= min ? v : fallback
}

@Injectable()
export class EmailConsumer implements OnModuleInit {
  private readonly logger = new Logger(EmailConsumer.name)
  private readonly domain = process.env.MAILGUN_DOMAIN ?? ''
  private readonly from =
    process.env.MAIL_FROM || (process.env.MAILGUN_DOMAIN ? `HospitalYellow <no-reply@${process.env.MAILGUN_DOMAIN}>` : DEFAULT_FROM)
  private readonly replyTo = process.env.MAIL_REPLY_TO?.trim() || null
  private readonly client: MailgunClient | null = null
  /** Motivo por el que no se consume (null = activo). Se registra UNA vez al arrancar, sin `warn`. */
  private readonly disabledReason: string | null = null
  /** Intentos totales por correo ante errores transitorios (EMAIL_MAX_ATTEMPTS, por defecto 5). */
  private readonly maxAttempts = intEnv('EMAIL_MAX_ATTEMPTS', 5, 1)
  /** Espera del primer reintento (EMAIL_RETRY_BASE_MS, 30 s); se duplica en cada intento hasta EMAIL_RETRY_MAX_MS (1 h). */
  private readonly retryBaseMs = intEnv('EMAIL_RETRY_BASE_MS', 30_000, 100)
  private readonly retryMaxMs = intEnv('EMAIL_RETRY_MAX_MS', 3_600_000, 100)

  constructor(
    private readonly rabbitMQService: RabbitMQService,
    @InjectRepository(UserInvitation) private readonly invitations: Repository<UserInvitation>,
    private readonly dataSource: DataSource
  ) {
    const key = process.env.MAILGUN_API_KEY
    if ((process.env.EMAIL_DELIVERY ?? '').trim().toLowerCase() === 'disabled') {
      this.disabledReason = 'EMAIL_DELIVERY=disabled'
    } else if (key && this.domain) {
      // MAILGUN_URL: https://api.mailgun.net (EE. UU., por defecto) o https://api.eu.mailgun.net (UE).
      this.client = new Mailgun(FormData).client({ username: 'api', key, url: process.env.MAILGUN_URL || undefined })
    } else {
      this.disabledReason = 'MAILGUN_API_KEY / MAILGUN_DOMAIN sin configurar'
    }
  }

  /**
   * Sin Mailgun configurado o con `EMAIL_DELIVERY=disabled` (pruebas, desarrollo) no se consume nada: los mensajes se quedan
   * en sus colas (se enviarán cuando se active) y solo se escribe un mensaje informativo al arrancar.
   */
  async onModuleInit() {
    if (!this.client) {
      this.logger.log(`Envío de correos desactivado (${this.disabledReason}): los mensajes quedan en cola sin consumirse.`)
      return
    }
    try {
      const delays = new Set<number>()
      for (let attempt = 1; attempt < this.maxAttempts; attempt++) delays.add(retryDelayMs(attempt, this.retryBaseMs, this.retryMaxMs))
      for (const delay of delays) await this.rabbitMQService.assertRetryDelay(delay)
      await this.consume<ForgotPasswordEmailData>(RabbitMQService.QUEUES.FORGOT_PASSWORD, 'forgot-password', data =>
        data.to && data.subject && data.resetLink
          ? {
              to: data.to,
              subject: data.subject,
              template: 'forgot-password',
              variables: { resetLink: data.resetLink },
              resetTokenId: data.resetTokenId
            }
          : null
      )
      await this.consume<WelcomeEmailData>(RabbitMQService.QUEUES.WELCOME, 'welcome', data =>
        data.to && data.subject && data.firstname
          ? {
              to: data.to,
              subject: data.subject,
              template: 'welcome',
              variables: { firstname: data.firstname, loginUrl: data.loginUrl || `${(process.env.LOCAL_URL ?? '').replace(/\/+$/, '')}/login` }
            }
          : null
      )
      await this.consume<InvitationEmailData>(RabbitMQService.QUEUES.INVITATION, 'invitation', data =>
        data.to && data.subject && data.inviteLink
          ? {
              to: data.to,
              subject: data.subject,
              template: 'invitation',
              variables: { inviteLink: data.inviteLink },
              invitationId: data.invitationId
            }
          : null
      )
      await this.consume<NewResultEmailData>(RabbitMQService.QUEUES.NEW_RESULT, 'new-result', data =>
        this.patientEmail(data, 'new-result', { portalLink: data.portalLink })
      )
      await this.consume<AppointmentReminderEmailData>(RabbitMQService.QUEUES.APPOINTMENT_REMINDER, 'appointment-reminder', data =>
        this.patientEmail(data, 'appointment-reminder', {
          portalLink: data.portalLink,
          when: data.when,
          facilityName: data.facilityName,
          providerName: data.providerName
        })
      )
      await this.consume<AppointmentConfirmationEmailData>(RabbitMQService.QUEUES.APPOINTMENT_CONFIRMATION, 'appointment-confirmation', data => {
        const copy = confirmationCopy(data.event)
        return copy
          ? this.patientEmail(data, 'appointment-confirmation', {
              portalLink: data.portalLink,
              when: data.when,
              facilityName: data.facilityName,
              providerName: data.providerName,
              heading: copy.heading,
              intro: copy.intro
            })
          : null
      })
    } catch (error) {
      this.logger.warn(`No se pudo iniciar el consumo de colas de correo (RabbitMQ no disponible): ${error?.message ?? error}`)
    }
  }

  /**
   * Consume una cola: valida el mensaje, envía con la plantilla y confirma.
   * - Error transitorio (red, 5xx, 429): se reprograma con espera creciente hasta `EMAIL_MAX_ATTEMPTS` intentos.
   * - Error permanente o intentos agotados: estado `failed` con motivo y el mensaje va a `<cola>.dlq`.
   * - Idempotente: si el envío ya consta como hecho (invitación o envío al paciente fuera de `pending`), no se reenvía.
   * - Dirección suprimida (rebote permanente o queja avisados por el webhook): no se envía.
   */
  private async consume<T>(queue: string, kind: string, build: (data: T) => TemplateEmail | null): Promise<void> {
    await this.rabbitMQService.consume(queue, async msg => {
      if (!msg) return
      const attempt = Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 0) + 1
      let invitationId: string | undefined
      let dispatch: TemplateEmail['dispatch']
      let resetTokenId: string | undefined
      try {
        let data: T & Partial<PatientEmailBase>
        try {
          data = JSON.parse(msg.content.toString())
        } catch {
          throw new PermanentEmailError(`Mensaje de correo «${kind}» con JSON inválido`)
        }
        // Aunque falten otros campos, el envío del paciente queda en «failed» (no se queda «pending» para siempre).
        if (data?.dispatchId && data?.tenantId) dispatch = { id: data.dispatchId, tenantId: data.tenantId }
        // Igual para el token de restablecimiento: aunque el mensaje venga incompleto, su estado no queda «pending».
        const rawResetTokenId = (data as { resetTokenId?: unknown })?.resetTokenId
        if (typeof rawResetTokenId === 'string' && rawResetTokenId) resetTokenId = rawResetTokenId
        const email = build(data)
        if (!email) throw new PermanentEmailError(`Faltan campos obligatorios para el correo «${kind}»`)
        invitationId = email.invitationId
        if (await this.alreadyHandled(invitationId, dispatch, resetTokenId)) {
          this.rabbitMQService.channel.ack(msg)
          this.logger.log(`Correo «${kind}» ya procesado; no se reenvía`)
          return
        }
        const suppressed = await this.suppressionOf(email.to, !!dispatch)
        if (suppressed) {
          const reason = `Recipient address is suppressed (${suppressed})`
          await this.recordInvitation(invitationId, 'failed', reason)
          await this.recordDispatch(dispatch, 'skipped', reason)
          await this.recordResetToken(resetTokenId, 'failed', reason)
          this.rabbitMQService.channel.ack(msg)
          this.logger.log(`Correo «${kind}» no enviado a ${maskEmail(email.to)}: dirección suprimida (${suppressed})`)
          return
        }
        const messageId = await this.send(email)
        await this.recordInvitation(invitationId, 'sent', null, messageId)
        await this.recordDispatch(dispatch, 'sent', null, messageId)
        await this.recordResetToken(resetTokenId, 'sent', null, messageId)
        this.rabbitMQService.channel.ack(msg)
        this.logger.log(`Correo «${kind}» enviado a ${maskEmail(email.to)}${attempt > 1 ? ` (intento ${attempt})` : ''}`)
      } catch (error) {
        this.handleFailure(queue, kind, msg, attempt, error, invitationId, dispatch, resetTokenId).catch(e =>
          this.logger.error(`No se pudo procesar el fallo del correo «${kind}»: ${e?.message ?? e}`)
        )
      }
    })
  }

  /** Reintento con espera (transitorio y con intentos restantes) o cola de muertos + `failed` (permanente o agotado). */
  private async handleFailure(
    queue: string,
    kind: string,
    msg: ConsumeMessage,
    attempt: number,
    error: unknown,
    invitationId: string | undefined,
    dispatch: TemplateEmail['dispatch'],
    resetTokenId?: string
  ): Promise<void> {
    const { transient, reason } = classifyEmailError(error)
    const channel = this.rabbitMQService.channel
    const headers = { ...(msg.properties.headers ?? {}), [ATTEMPT_HEADER]: attempt }
    if (transient && attempt < this.maxAttempts) {
      const delay = retryDelayMs(attempt, this.retryBaseMs, this.retryMaxMs)
      this.rabbitMQService.publishRetry(queue, msg.content, delay, headers)
      channel.ack(msg)
      this.logger.warn(
        `Error transitorio al enviar el correo «${kind}» (intento ${attempt}/${this.maxAttempts}); reintento en ${delay} ms: ${reason}`
      )
      return
    }
    const finalReason = transient ? `Gave up after ${attempt} attempts: ${reason}` : reason
    this.rabbitMQService.publishDeadLetter(queue, msg.content, {
      ...headers,
      'x-email-error': finalReason.slice(0, 300),
      'x-email-failed-at': new Date().toISOString()
    })
    channel.ack(msg)
    this.logger.error(`Correo «${kind}» descartado a ${RabbitMQService.dlqOf(queue)}: ${finalReason}`)
    await this.recordInvitation(invitationId, 'failed', finalReason)
    await this.recordDispatch(dispatch, 'failed', finalReason)
    await this.recordResetToken(resetTokenId, 'failed', finalReason)
  }

  /** ¿El correo ya salió (o se cerró) en una entrega anterior? Evita reenviar por reentregas o reintentos. */
  private async alreadyHandled(
    invitationId: string | undefined,
    dispatch: TemplateEmail['dispatch'],
    resetTokenId?: string
  ): Promise<boolean> {
    if (invitationId) {
      const inv = await this.invitations.findOne({ where: { id: invitationId }, select: { id: true, emailStatus: true } })
      if (inv?.emailStatus === 'sent') return true
    }
    if (dispatch) {
      const rows: { status: string }[] = await this.dataSource.transaction(async manager => {
        await applyRlsContext(manager, { tenantId: dispatch.tenantId })
        return manager.query('SELECT "status" FROM "patient_email_dispatches" WHERE "id" = $1 AND "tenant_id" = $2', [dispatch.id, dispatch.tenantId])
      })
      if (rows[0] && rows[0].status !== 'pending') return true
    }
    if (resetTokenId && UUID_RE.test(resetTokenId)) {
      const rows: { email_status: string | null }[] = await this.dataSource.query(
        'SELECT "email_status" FROM "password_reset_tokens" WHERE "id" = $1',
        [resetTokenId]
      )
      if (rows[0]?.email_status === 'sent') return true
    }
    return false
  }

  /**
   * Estado del correo de restablecimiento (auditoría/soporte interno; el endpoint público no lo expone). La tabla no tiene
   * RLS. No reescribe un «sent» con «failed» de un reintento tardío; el rebote posterior lo marca el webhook.
   */
  private async recordResetToken(
    id: string | undefined,
    status: 'sent' | 'failed',
    error: string | null,
    messageId: string | null = null
  ): Promise<void> {
    if (!id || !UUID_RE.test(id)) return
    try {
      await this.dataSource.query(
        `UPDATE "password_reset_tokens" SET "email_status" = $2, "email_error" = $3, "email_updated_at" = now(),
           "provider_message_id" = COALESCE($4, "provider_message_id")
         WHERE "id" = $1 AND "email_status" IS DISTINCT FROM 'sent'`,
        [id, status, error ? error.slice(0, 300) : null, messageId]
      )
    } catch (e) {
      this.logger.warn(`No se pudo registrar el estado del correo de restablecimiento: ${e?.message ?? e}`)
    }
  }

  private suppressionOf(to: string, patientNotification: boolean) {
    return findSuppression(this.dataSource.manager, to, patientNotification)
  }

  /** Deja en la invitación si el correo salió, para que las pantallas avisen cuando no llegó. Un fallo aquí no debe perder el mensaje. */
  private async recordInvitation(
    id: string | undefined,
    status: 'sent' | 'failed',
    error: string | null,
    messageId: string | null = null
  ): Promise<void> {
    if (!id) return
    try {
      await this.invitations.update(
        { id },
        {
          emailStatus: status,
          emailError: error ? error.slice(0, 300) : null,
          emailUpdatedAt: new Date(),
          ...(messageId ? { providerMessageId: messageId } : {})
        }
      )
    } catch (e) {
      this.logger.warn(`No se pudo registrar el estado del correo de la invitación: ${e?.message ?? e}`)
    }
  }

  /** Correo al paciente: exige el envío reclamado y todas las variables; ninguna lleva datos clínicos. */
  private patientEmail(data: PatientEmailBase, template: string, variables: Record<string, string | undefined>): TemplateEmail | null {
    if (!data.to || !data.subject || !data.dispatchId || !data.tenantId) return null
    if (Object.values(variables).some(value => typeof value !== 'string' || !value)) return null
    return {
      to: data.to,
      subject: data.subject,
      template,
      variables: variables as Record<string, string>,
      dispatch: { id: data.dispatchId, tenantId: data.tenantId }
    }
  }

  /** Estado del envío al paciente (con el contexto RLS de su hospital). Solo pasa de «pending»: nunca reescribe un estado final. */
  private async recordDispatch(
    dispatch: TemplateEmail['dispatch'],
    status: 'sent' | 'failed' | 'skipped',
    error: string | null,
    messageId: string | null = null
  ): Promise<void> {
    if (!dispatch) return
    try {
      await this.dataSource.transaction(async manager => {
        await applyRlsContext(manager, { tenantId: dispatch.tenantId })
        await manager.query(
          `UPDATE "patient_email_dispatches" SET "status" = $3, "error" = $4, "provider_message_id" = COALESCE($5, "provider_message_id"),
             "updated_at" = now()
           WHERE "id" = $1 AND "tenant_id" = $2 AND "status" = 'pending'`,
          [dispatch.id, dispatch.tenantId, status, error ? error.slice(0, 300) : null, messageId]
        )
      })
    } catch (e) {
      this.logger.warn(`No se pudo registrar el estado del correo al paciente: ${e?.message ?? e}`)
    }
  }

  /** Envía y devuelve el `Message-Id` de Mailgun (sin `<>`) para cruzarlo con los webhooks de rebotes. */
  private async send(email: TemplateEmail): Promise<string | null> {
    const res = await (this.client as MailgunClient).messages.create(this.domain, {
      from: this.from,
      to: [email.to],
      subject: email.subject,
      template: email.template,
      'h:X-Mailgun-Variables': JSON.stringify(email.variables),
      // Las respuestas del destinatario llegan a esta dirección (el remitente sigue siendo del dominio de Mailgun).
      ...(this.replyTo ? { 'h:Reply-To': this.replyTo } : {})
    })
    return normalizeMessageId(res?.id)
  }
}
