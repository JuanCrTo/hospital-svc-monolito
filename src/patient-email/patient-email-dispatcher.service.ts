import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron, SchedulerRegistry } from '@nestjs/schedule'
import { DataSource, EntityManager } from 'typeorm'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { EmailService } from 'src/email/email.service'
import { AppointmentConfirmationEvent, PatientEmailData } from 'src/email/interfaces/email.interface'
import { PATIENT_EMAIL_SUBJECTS } from 'src/email/patient-email.copy'
import {
  AppointmentSnapshot,
  PatientEmailKind,
  ResultSnapshot,
  confirmationEvent,
  dedupeKeys,
  formatWhen,
  isReminderDue,
  positiveNumber
} from './patient-email.rules'

interface Recipient {
  patientId: string
  userId: string
  email: string
  optOut: boolean
}

interface Claim {
  kind: PatientEmailKind
  event: AppointmentConfirmationEvent | null
  key: string
  resourceId: string
  appointmentStartsAt: Date | null
  status: 'pending' | 'skipped'
  error: string | null
}

interface AppointmentRow {
  id: string
  patient_id: string
  status: string
  starts_at: Date
  created_at: Date
  updated_at: Date
  canceled_at: Date | null
  facility_name: string
  timezone: string | null
  provider_name: string | null
  last_confirmed: Date | null
  reminded: boolean
}

interface ResultRow {
  id: string
  order_id: string
  amends: boolean
  patient_id: string
  source: 'lab' | 'imaging'
}

export interface SweepSummary {
  tenants: number
  queued: number
  skipped: number
  failed: number
}

/**
 * Correos al paciente del portal por consulta periódica (no por llamadas desde órdenes/citas):
 * - solo ve cambios ya confirmados (la transacción del resultado o la cita ya hizo commit);
 * - no toca los servicios de órdenes y citas (otros módulos cambian a la vez);
 * - la idempotencia la da la clave única de `patient_email_dispatches`: cada aviso se reclama con
 *   `INSERT … ON CONFLICT DO NOTHING RETURNING` y solo la instancia que lo reclama lo encola.
 *
 * Variables: PATIENT_EMAILS_ENABLED (resultados y confirmaciones; false por defecto), APPOINTMENT_REMINDERS_ENABLED
 * (false por defecto), APPOINTMENT_REMINDER_WINDOW_HOURS (24), PATIENT_EMAILS_LOOKBACK_HOURS (24),
 * PATIENT_EMAILS_CRON (cada 5 min), PATIENT_EMAILS_INTERVAL_SECONDS (opcional).
 */
@Injectable()
export class PatientEmailDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PatientEmailDispatcherService.name)
  private running = false

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly schedulerRegistry: SchedulerRegistry
  ) {}

  /** PATIENT_EMAILS_INTERVAL_SECONDS (opcional, p. ej. pruebas): barrido cada N segundos además del cron. */
  onModuleInit(): void {
    const seconds = Number(this.configService.get<string>('PATIENT_EMAILS_INTERVAL_SECONDS'))
    if (Number.isFinite(seconds) && seconds >= 1) {
      this.schedulerRegistry.addInterval(
        'patient-emails-interval',
        setInterval(() => void this.scheduled(), seconds * 1000)
      )
    }
  }

  onModuleDestroy(): void {
    if (this.schedulerRegistry.doesExist('interval', 'patient-emails-interval')) this.schedulerRegistry.deleteInterval('patient-emails-interval')
  }

  private flag(name: string): boolean {
    return this.configService.get<string>(name) === 'true'
  }

  @Cron(process.env.PATIENT_EMAILS_CRON || '0 */5 * * * *', { name: 'patient-emails' })
  async scheduled(): Promise<void> {
    if (this.running) return
    const events = this.flag('PATIENT_EMAILS_ENABLED')
    const reminders = this.flag('APPOINTMENT_REMINDERS_ENABLED')
    if (!events && !reminders) return
    this.running = true
    try {
      await this.sweep({ events, reminders })
    } catch (error) {
      this.logger.error(`Patient email sweep failed: ${(error as Error).message}`)
    } finally {
      this.running = false
    }
  }

  /** Recorre todos los hospitales, cada uno con su propio contexto RLS. */
  async sweep(options: { events: boolean; reminders: boolean }, now = new Date()): Promise<SweepSummary> {
    const tenants: Array<{ id: string }> = await this.dataSource.transaction(async manager => {
      await applyRlsContext(manager, { isPlatform: true })
      return manager.query(`SELECT "id" FROM "tenants"`)
    })
    const summary: SweepSummary = { tenants: tenants.length, queued: 0, skipped: 0, failed: 0 }
    for (const { id } of tenants) {
      try {
        const partial = await this.sweepTenant(id, options, now)
        summary.queued += partial.queued
        summary.skipped += partial.skipped
        summary.failed += partial.failed
      } catch (error) {
        this.logger.error(`Patient email sweep failed for a tenant: ${(error as Error).message}`)
      }
    }
    return summary
  }

  private async sweepTenant(tenantId: string, options: { events: boolean; reminders: boolean }, now: Date): Promise<Omit<SweepSummary, 'tenants'>> {
    const lookbackHours = positiveNumber(this.configService.get<string>('PATIENT_EMAILS_LOOKBACK_HOURS'), 24)
    const windowHours = positiveNumber(this.configService.get<string>('APPOINTMENT_REMINDER_WINDOW_HOURS'), 24)
    const portal = `${(this.configService.get<string>('LOCAL_URL') ?? '').replace(/\/+$/, '')}/portal`
    const out = { queued: 0, skipped: 0, failed: 0 }

    // Lectura en una transacción con el contexto del hospital; cada reclamo hace commit por separado ANTES de encolar
    // (el consumidor actualiza el estado del envío: la fila debe existir ya para él).
    const read = await this.inTenant(tenantId, async manager => {
      const appointments: AppointmentRow[] = await manager.query(
        `SELECT a."id", a."patient_id", a."status", a."starts_at", a."created_at", a."updated_at", a."canceled_at",
                f."name" AS "facility_name", f."timezone", pp."display_name" AS "provider_name",
                (SELECT d."appointment_starts_at" FROM "patient_email_dispatches" d
                  WHERE d."tenant_id" = a."tenant_id" AND d."kind" = 'appointment_confirmation' AND d."resource_id" = a."id"
                  ORDER BY d."created_at" DESC LIMIT 1) AS "last_confirmed",
                EXISTS (SELECT 1 FROM "patient_email_dispatches" d
                  WHERE d."tenant_id" = a."tenant_id" AND d."dedupe_key" = 'appointment:' || a."id" || ':reminder') AS "reminded"
           FROM "appointments" a
           JOIN "patients" p ON p."id" = a."patient_id" AND p."user_id" IS NOT NULL
           JOIN "facilities" f ON f."id" = a."facility_id"
           LEFT JOIN "provider_profiles" pp ON pp."tenant_id" = a."tenant_id" AND pp."user_id" = a."provider_user_id"
          WHERE a."tenant_id" = $1 AND a."starts_at" > $2
            AND (($3 AND (a."created_at" >= $4 OR a."updated_at" >= $4 OR a."canceled_at" >= $4))
              OR ($5 AND a."status" = 'scheduled' AND a."starts_at" <= $6))
          ORDER BY a."starts_at"
          LIMIT 1000`,
        [
          tenantId,
          now,
          options.events,
          new Date(now.getTime() - lookbackHours * 3_600_000),
          options.reminders,
          new Date(now.getTime() + windowHours * 3_600_000)
        ]
      )
      const results: ResultRow[] = options.events
        ? await manager.query(
            `SELECT r."id", r."order_id", (r."amends_result_id" IS NOT NULL) AS "amends", o."patient_id", 'lab' AS "source"
               FROM "lab_results" r JOIN "clinical_orders" o ON o."id" = r."order_id"
              WHERE r."tenant_id" = $1 AND r."status" IN ('final', 'corrected') AND r."created_at" >= $2
                AND NOT EXISTS (SELECT 1 FROM "lab_results" n WHERE n."amends_result_id" = r."id")
             UNION ALL
             SELECT s."id", s."order_id", (s."amends_study_id" IS NOT NULL), o."patient_id", 'imaging'
               FROM "imaging_studies" s JOIN "clinical_orders" o ON o."id" = s."order_id"
              WHERE s."tenant_id" = $1 AND s."status" IN ('final', 'corrected') AND s."created_at" >= $2
                AND NOT EXISTS (SELECT 1 FROM "imaging_studies" n WHERE n."amends_study_id" = s."id")
             LIMIT 2000`,
            [tenantId, new Date(now.getTime() - lookbackHours * 3_600_000)]
          )
        : []

      const patientIds = [...new Set([...appointments.map(a => a.patient_id), ...results.map(r => r.patient_id)])]
      const recipients = patientIds.length ? await this.recipients(manager, tenantId, patientIds) : new Map<string, Recipient>()
      return { appointments, results, recipients }
    })
    const { appointments, results, recipients } = read
    // 1. Confirmaciones (antes que los recordatorios: el paciente recibe primero la cita y luego el aviso).
    for (const row of appointments) {
      const recipient = recipients.get(row.patient_id)
      if (!recipient || !options.events) continue
      const snapshot = toSnapshot(row)
      const event = confirmationEvent(snapshot, row.last_confirmed ? new Date(row.last_confirmed) : null, now, lookbackHours)
      if (!event) continue
      const claim = this.claimFor(
        recipient,
        'appointment_confirmation',
        event,
        dedupeKeys.confirmation(row.id, event, snapshot.startsAt),
        row.id,
        snapshot.startsAt
      )
      const id = await this.claim(tenantId, recipient, claim, event === 'cancelled' ? 'cancelled' : 'scheduled')
      if (!id) continue
      if (claim.status === 'skipped') {
        out.skipped++
        continue
      }
      await this.publish(tenantId, id, out, {
        type: 'appointment-confirmation',
        event,
        to: recipient.email,
        subject: PATIENT_EMAIL_SUBJECTS.confirmation[event],
        dispatchId: id,
        tenantId,
        portalLink: `${portal}/appointments`,
        ...appointmentDetails(row)
      })
    }

    // 2. Recordatorios: uno por cita, solo si sigue agendada a la misma hora al reclamarlo.
    for (const row of appointments) {
      const recipient = recipients.get(row.patient_id)
      if (!recipient || !options.reminders || row.reminded) continue
      const snapshot = toSnapshot(row)
      if (!isReminderDue(snapshot, now, windowHours)) continue
      const claim = this.claimFor(recipient, 'appointment_reminder', null, dedupeKeys.reminder(row.id), row.id, snapshot.startsAt)
      const id = await this.claim(tenantId, recipient, claim, 'scheduled')
      if (!id) continue
      if (claim.status === 'skipped') {
        out.skipped++
        continue
      }
      await this.publish(tenantId, id, out, {
        type: 'appointment-reminder',
        to: recipient.email,
        subject: PATIENT_EMAIL_SUBJECTS.reminder,
        dispatchId: id,
        tenantId,
        portalLink: `${portal}/appointments`,
        ...appointmentDetails(row)
      })
    }

    // 3. Resultados: un solo correo por paciente y barrido (los demás avisos nuevos quedan «skipped» agrupados).
    const byPatient = new Map<string, ResultRow[]>()
    for (const row of results) byPatient.set(row.patient_id, [...(byPatient.get(row.patient_id) ?? []), row])
    for (const [patientId, rows] of byPatient) {
      const recipient = recipients.get(patientId)
      if (!recipient) continue
      const keys = new Map<string, ResultRow>()
      for (const row of rows) {
        const snapshot: ResultSnapshot = { id: row.id, orderId: row.order_id, amends: row.amends }
        const key = dedupeKeys.result(snapshot)
        if (!keys.has(key)) keys.set(key, row)
      }
      let primary: { id: string; source: ResultRow['source'] } | null = null
      for (const [key, row] of keys) {
        const claim = this.claimFor(recipient, 'new_result', null, key, row.order_id, null)
        if (primary && claim.status === 'pending') {
          claim.status = 'skipped'
          claim.error = 'grouped'
        }
        const id = await this.claim(tenantId, recipient, claim, null)
        if (!id) continue
        if (claim.status === 'skipped') out.skipped++
        else primary = { id, source: row.source }
      }
      if (!primary) continue
      await this.publish(tenantId, primary.id, out, {
        type: 'new-result',
        to: recipient.email,
        subject: PATIENT_EMAIL_SUBJECTS.newResult,
        dispatchId: primary.id,
        tenantId,
        portalLink: `${portal}/${primary.source === 'imaging' ? 'imaging' : 'lab-results'}`
      })
    }
    return out
  }

  /** Pacientes con cuenta activa del portal y su preferencia de correo. */
  private async recipients(manager: EntityManager, tenantId: string, patientIds: string[]): Promise<Map<string, Recipient>> {
    const rows: Array<{ patient_id: string; user_id: string; email: string; opt_out: boolean }> = await manager.query(
      `SELECT p."id" AS "patient_id", u."id" AS "user_id", u."email", COALESCE(pref."email_opt_out", false) AS "opt_out"
         FROM "patients" p
         JOIN "users" u ON u."id" = p."user_id" AND u."status" = 'active'
         LEFT JOIN "patient_email_preferences" pref ON pref."tenant_id" = p."tenant_id" AND pref."user_id" = u."id"
        WHERE p."tenant_id" = $1 AND p."id" = ANY($2)`,
      [tenantId, patientIds]
    )
    return new Map(
      rows.filter(r => !!r.email).map(r => [r.patient_id, { patientId: r.patient_id, userId: r.user_id, email: r.email, optOut: r.opt_out }])
    )
  }

  private claimFor(
    recipient: Recipient,
    kind: PatientEmailKind,
    event: AppointmentConfirmationEvent | null,
    key: string,
    resourceId: string,
    appointmentStartsAt: Date | null
  ): Claim {
    // Con la preferencia de no recibir correos el aviso se reclama igual («skipped»): no se envía después aunque cambie.
    return {
      kind,
      event,
      key,
      resourceId,
      appointmentStartsAt,
      status: recipient.optOut ? 'skipped' : 'pending',
      error: recipient.optOut ? 'opt_out' : null
    }
  }

  /**
   * Reclama el envío. Devuelve el id solo a quien lo inserta; si otra instancia ya lo hizo (clave única) devuelve null.
   * Para citas exige, en la misma sentencia, que la cita siga en el estado esperado y a la misma hora (no se avisa
   * de una cita cancelada o reprogramada entre la consulta y el reclamo).
   */
  private async claim(tenantId: string, recipient: Recipient, claim: Claim, expectStatus: string | null): Promise<string | null> {
    const params = [
      tenantId,
      recipient.patientId,
      recipient.userId,
      claim.kind,
      claim.event,
      claim.key,
      claim.resourceId,
      claim.appointmentStartsAt,
      claim.status,
      claim.error
    ]
    const guard = expectStatus
      ? `WHERE EXISTS (SELECT 1 FROM "appointments" a WHERE a."id" = $7 AND a."tenant_id" = $1 AND a."status" = $11 AND a."starts_at" = $8)`
      : ''
    const rows: Array<{ id: string }> = await this.inTenant(tenantId, manager =>
      manager.query(
        `INSERT INTO "patient_email_dispatches"
         ("tenant_id", "patient_id", "user_id", "kind", "event", "dedupe_key", "resource_id", "appointment_starts_at", "status", "error")
       SELECT $1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10 ${guard}
       ON CONFLICT ("tenant_id", "dedupe_key") DO NOTHING
       RETURNING "id"`,
        expectStatus ? [...params, expectStatus] : params
      )
    )
    return rows[0]?.id ?? null
  }

  /** Encola el correo; si la cola no está disponible el envío queda «failed» (no se reintenta solo: nunca dos correos). */
  private async publish(tenantId: string, dispatchId: string, out: { queued: number; failed: number }, data: PatientEmailData): Promise<void> {
    try {
      await this.emailService.sendPatientEmail(data)
      out.queued++
    } catch (error) {
      out.failed++
      await this.inTenant(tenantId, manager =>
        manager.query(
          `UPDATE "patient_email_dispatches" SET "status" = 'failed', "error" = $3, "updated_at" = now() WHERE "id" = $1 AND "tenant_id" = $2`,
          [dispatchId, tenantId, String((error as Error)?.message ?? error).slice(0, 300)]
        )
      )
    }
  }

  /** Transacción corta con el contexto RLS del hospital. */
  private async inTenant<T>(tenantId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async manager => {
      await applyRlsContext(manager, { tenantId })
      return work(manager)
    })
  }
}

function toSnapshot(row: AppointmentRow): AppointmentSnapshot {
  return {
    id: row.id,
    status: row.status,
    startsAt: new Date(row.starts_at),
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    canceledAt: row.canceled_at ? new Date(row.canceled_at) : null
  }
}

function appointmentDetails(row: AppointmentRow): { when: string; facilityName: string; providerName: string } {
  return {
    when: formatWhen(new Date(row.starts_at), row.timezone),
    facilityName: row.facility_name || 'Sede del hospital',
    providerName: row.provider_name || 'Profesional asignado'
  }
}
