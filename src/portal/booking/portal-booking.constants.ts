import { MAX_ACTIVE_PORTAL_APPOINTMENTS, MIN_HOURS_BEFORE_CHANGE } from '../care/constants/care.constants'

/** Profesionales consultados como máximo en una búsqueda de «el primero disponible» (acota el costo de la consulta). */
export const MAX_PROVIDERS_PER_SEARCH = 25

/** Días que se buscan por defecto y como máximo en una consulta del asistente de reserva. */
export const DEFAULT_SEARCH_DAYS = 14
export const MAX_SEARCH_DAYS = 31

/** Tipos de novedad laboral que dejan al profesional ausente (mismas que bloquean turnos). */
export const ABSENCE_NOVELTY_TYPES = ['licencia', 'vacaciones', 'suspension'] as const

export interface BookingPolicy {
  /** Anticipación mínima en minutos: no se reserva un cupo que empieza antes de ahora + este valor. */
  minLeadMinutes: number
  /** Anticipación máxima en días: no se reserva más allá de hoy + este valor. */
  maxLeadDays: number
  /** Citas futuras agendadas (por cualquier canal) que puede tener un paciente para reservar otra en el portal. */
  maxUpcoming: number
}

const intFromEnv = (name: string, fallback: number, min: number, max: number): number => {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

/**
 * Política de autoagendamiento (configurable por variables de entorno, con valores por defecto prudentes):
 * - `PORTAL_BOOKING_MIN_LEAD_MINUTES` (120): igual a la ventana en la que el paciente ya no puede cancelar ni reprogramar,
 *   así nadie reserva un cupo que tampoco podría soltar, y la sede alcanza a preparar la atención.
 * - `PORTAL_BOOKING_MAX_LEAD_DAYS` (60): evita acaparar agenda a meses vista.
 * - `PORTAL_BOOKING_MAX_UPCOMING` (5): tope de citas futuras por paciente; frena el abuso (reservar muchos cupos para
 *   «elegir después») sin estorbar a quien necesita varias especialidades. Se cuenta bajo el bloqueo del paciente.
 */
export function bookingPolicy(): BookingPolicy {
  return {
    minLeadMinutes: intFromEnv('PORTAL_BOOKING_MIN_LEAD_MINUTES', MIN_HOURS_BEFORE_CHANGE * 60, 0, 10_080),
    maxLeadDays: intFromEnv('PORTAL_BOOKING_MAX_LEAD_DAYS', 60, 1, 365),
    maxUpcoming: intFromEnv('PORTAL_BOOKING_MAX_UPCOMING', MAX_ACTIVE_PORTAL_APPOINTMENTS, 1, 50)
  }
}
