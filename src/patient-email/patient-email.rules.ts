import { AppointmentConfirmationEvent } from '../email/interfaces/email.interface'

/** Reglas puras de los correos al paciente (sin BD): qué aviso corresponde y con qué clave de idempotencia. */

export type PatientEmailKind = 'new_result' | 'appointment_reminder' | 'appointment_confirmation'

export interface AppointmentSnapshot {
  id: string
  status: string
  startsAt: Date
  createdAt: Date
  updatedAt: Date
  canceledAt: Date | null
}

export interface ResultSnapshot {
  /** Id del resultado (laboratorio) o estudio (imagen). */
  id: string
  orderId: string
  /** true si corrige un resultado anterior (`amends_*`). */
  amends: boolean
}

const HOUR = 3_600_000

/** Recordatorio pendiente: cita agendada que empieza dentro de la ventana (y no ya empezada). */
export function isReminderDue(appointment: AppointmentSnapshot, now: Date, windowHours: number): boolean {
  if (appointment.status !== 'scheduled') return false
  const lead = appointment.startsAt.getTime() - now.getTime()
  return lead > 0 && lead <= windowHours * HOUR
}

/**
 * Confirmación que corresponde a la cita, o null.
 * - cancelada recientemente y aún futura → `cancelled`;
 * - agendada y futura: sin confirmación previa → `created` si se creó dentro de la ventana, `rescheduled` si se creó antes
 *   pero cambió dentro de la ventana; con confirmación previa a otra hora → `rescheduled`; a la misma hora → nada.
 * `lastConfirmedStartsAt` es la hora de la cita en la última confirmación reclamada (null si no hubo).
 */
export function confirmationEvent(
  appointment: AppointmentSnapshot,
  lastConfirmedStartsAt: Date | null,
  now: Date,
  lookbackHours: number
): AppointmentConfirmationEvent | null {
  const since = now.getTime() - lookbackHours * HOUR
  if (appointment.startsAt.getTime() <= now.getTime()) return null
  if (appointment.status === 'cancelled') {
    return appointment.canceledAt && appointment.canceledAt.getTime() >= since ? 'cancelled' : null
  }
  if (appointment.status !== 'scheduled') return null
  if (lastConfirmedStartsAt) return lastConfirmedStartsAt.getTime() === appointment.startsAt.getTime() ? null : 'rescheduled'
  if (appointment.createdAt.getTime() >= since) return 'created'
  return appointment.updatedAt.getTime() >= since ? 'rescheduled' : null
}

/** Clave única del envío (por hospital): define qué no se repite nunca. */
export const dedupeKeys = {
  /** Un solo recordatorio por cita, aunque se reprograme (el cambio ya tiene su propia confirmación). */
  reminder: (appointmentId: string) => `appointment:${appointmentId}:reminder`,
  /** Una confirmación por evento; cada reprogramación es otro evento (por la nueva hora). */
  confirmation: (appointmentId: string, event: AppointmentConfirmationEvent, startsAt: Date) =>
    event === 'rescheduled' ? `appointment:${appointmentId}:rescheduled:${startsAt.getTime()}` : `appointment:${appointmentId}:${event}`,
  /** Un aviso por orden (varios analitos = un correo) y otro por cada corrección. */
  result: (result: ResultSnapshot) => (result.amends ? `result:${result.id}:corrected` : `result-order:${result.orderId}`)
}

/** Fecha/hora legible en la zona de la sede (es-CO). */
export function formatWhen(startsAt: Date, timeZone: string | null): string {
  try {
    return startsAt.toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short', timeZone: timeZone || 'America/Bogota' })
  } catch {
    return startsAt.toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Bogota' })
  }
}

/** Lee un número positivo de configuración con su valor por defecto. */
export function positiveNumber(raw: string | undefined, fallback: number): number {
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : fallback
}
