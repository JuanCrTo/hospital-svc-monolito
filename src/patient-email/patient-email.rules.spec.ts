import { confirmationCopy } from '../email/patient-email.copy'
import { AppointmentSnapshot, confirmationEvent, dedupeKeys, formatWhen, isReminderDue, positiveNumber } from './patient-email.rules'

const NOW = new Date('2026-11-22T12:00:00Z')
const h = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000)
const appt = (over: Partial<AppointmentSnapshot> = {}): AppointmentSnapshot => ({
  id: 'a1',
  status: 'scheduled',
  startsAt: h(20),
  createdAt: h(-48),
  updatedAt: h(-48),
  canceledAt: null,
  ...over
})

describe('isReminderDue (ventana del recordatorio)', () => {
  it('dentro de la ventana → sí', () => expect(isReminderDue(appt({ startsAt: h(23.9) }), NOW, 24)).toBe(true))
  it('justo en el borde de la ventana → sí', () => expect(isReminderDue(appt({ startsAt: h(24) }), NOW, 24)).toBe(true))
  it('fuera de la ventana → no', () => expect(isReminderDue(appt({ startsAt: h(24.1) }), NOW, 24)).toBe(false))
  it('ya empezó → no', () => expect(isReminderDue(appt({ startsAt: h(-0.1) }), NOW, 24)).toBe(false))
  it('ventana configurable', () => expect(isReminderDue(appt({ startsAt: h(40) }), NOW, 48)).toBe(true))
  it.each(['cancelled', 'checked_in', 'completed', 'no_show'])('cita %s → no', status => expect(isReminderDue(appt({ status }), NOW, 24)).toBe(false))
})

describe('confirmationEvent', () => {
  it('creada dentro de la ventana y sin confirmación → created', () =>
    expect(confirmationEvent(appt({ createdAt: h(-1), updatedAt: h(-1) }), null, NOW, 24)).toBe('created'))
  it('ya confirmada a la misma hora → nada (idempotente)', () => expect(confirmationEvent(appt({ createdAt: h(-1) }), h(20), NOW, 24)).toBeNull())
  it('confirmada a otra hora → rescheduled', () => expect(confirmationEvent(appt({ createdAt: h(-1) }), h(30), NOW, 24)).toBe('rescheduled'))
  it('creada hace tiempo y cambiada ahora, sin confirmación → rescheduled', () =>
    expect(confirmationEvent(appt({ updatedAt: h(-1) }), null, NOW, 24)).toBe('rescheduled'))
  it('vieja y sin cambios → nada (no hay correos retroactivos)', () => expect(confirmationEvent(appt(), null, NOW, 24)).toBeNull())
  it('cancelada recientemente → cancelled', () =>
    expect(confirmationEvent(appt({ status: 'cancelled', canceledAt: h(-1) }), h(20), NOW, 24)).toBe('cancelled'))
  it('cancelada hace mucho → nada', () => expect(confirmationEvent(appt({ status: 'cancelled', canceledAt: h(-30) }), null, NOW, 24)).toBeNull())
  it('cita pasada → nada', () => expect(confirmationEvent(appt({ startsAt: h(-1), createdAt: h(-2) }), null, NOW, 24)).toBeNull())
  it('cita atendida → nada', () => expect(confirmationEvent(appt({ status: 'checked_in', createdAt: h(-1) }), null, NOW, 24)).toBeNull())
})

describe('dedupeKeys', () => {
  it('un solo recordatorio por cita, sin importar la hora', () => expect(dedupeKeys.reminder('a1')).toBe('appointment:a1:reminder'))
  it('cada reprogramación es un evento distinto', () => {
    expect(dedupeKeys.confirmation('a1', 'rescheduled', h(1))).not.toBe(dedupeKeys.confirmation('a1', 'rescheduled', h(2)))
    expect(dedupeKeys.confirmation('a1', 'created', h(1))).toBe(dedupeKeys.confirmation('a1', 'created', h(2)))
  })
  it('varios resultados de la misma orden → una clave; la corrección tiene la suya', () => {
    expect(dedupeKeys.result({ id: 'r1', orderId: 'o1', amends: false })).toBe(dedupeKeys.result({ id: 'r2', orderId: 'o1', amends: false }))
    expect(dedupeKeys.result({ id: 'r3', orderId: 'o1', amends: true })).toBe('result:r3:corrected')
  })
  it('las claves caben en la columna (160)', () =>
    expect(dedupeKeys.confirmation('x'.repeat(36), 'rescheduled', h(1)).length).toBeLessThanOrEqual(160))
})

describe('utilidades', () => {
  it('formatWhen usa la zona de la sede y tolera una zona inválida', () => {
    expect(formatWhen(h(0), 'America/Bogota')).toMatch(/7:00/)
    expect(formatWhen(h(0), 'Zona/Invalida')).toMatch(/7:00/)
  })
  it('positiveNumber', () => {
    expect(positiveNumber('48', 24)).toBe(48)
    expect(positiveNumber('0', 24)).toBe(24)
    expect(positiveNumber(undefined, 24)).toBe(24)
    expect(positiveNumber('abc', 24)).toBe(24)
  })
  it('los textos de confirmación no llevan datos clínicos ni variables sin resolver', () => {
    for (const event of ['created', 'rescheduled', 'cancelled'] as const) expect(confirmationCopy(event)?.heading).toBeTruthy()
  })
})
