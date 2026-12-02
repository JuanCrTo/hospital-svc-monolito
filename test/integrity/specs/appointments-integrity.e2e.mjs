// Fase 4 · 9 (punto 1): integridad de citas en BD — sin solapamientos por profesional ni por paciente (en ninguna sede),
// agendas sin solaparse, máquina de estados y citas no borrables.
import { call, check, ctx, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('ap', 'admin@t.test', [['doc@t.test', ['physician']], ['shared@t.test', ['physician']], ['local@t.test', ['physician']]])
let A = tokens.admin
const DOC = uid('doc@t.test'), DOC2 = uid('shared@t.test'), DOC3 = uid('local@t.test'), ADMIN = uid('admin@t.test')
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const docMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'doc@t.test').id
await call('POST', `/iam/memberships/${docMid}/facilities`, A, { facilityId: F2 })
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1) // la asignación cambia la versión de permisos

const tz = sql(`select timezone from facilities where id='${F1}'`)
check('test facilities use a fixed-offset zone (America/Bogota)', tz === 'America/Bogota', tz)
const D = new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10)
const weekday = new Date(`${D}T12:00:00Z`).getUTCDay()
const at = (hhmm, date = D) => { const [h, m] = hhmm.split(':').map(Number); return new Date(Date.UTC(...date.split('-').map((v, i) => i === 1 ? v - 1 : +v), h + 5, m)).toISOString() }
let seq = 0
const patient = async () => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(8100 + ++seq), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const book = (patientId, providerId, startsAt, durationMinutes = 30) => call('POST', '/appointments', A, { patientId, providerId, startsAt, durationMinutes })
const insertSql = (facility, patientId, providerId, from, to, status = 'scheduled') =>
  sqlErr(`insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by) values ('${T.id}','${facility}','${patientId}','${providerId}','${from}','${to}','${status}','${ADMIN}')`)

// ── Agendas ──────────────────────────────────────────────────────
const s1 = await call('POST', '/appointments/schedules', A, { providerId: DOC, weekday, startTime: '08:00', endTime: '12:00', slotMinutes: 30 })
check('schedule created in F1', ok(s1), fmt(s1))
const A2 = await ctx('admin@t.test', T.id, F2)
const s2 = await call('POST', '/appointments/schedules', A2, { providerId: DOC, weekday, startTime: '10:00', endTime: '14:00', slotMinutes: 30 })
check('overlapping schedule of the same provider in ANOTHER facility → 409', s2.status === 409 && /overlaps another active schedule/.test(s2.message), fmt(s2))
check('adjacent schedule (12:00–16:00) in another facility is fine', ok(await call('POST', '/appointments/schedules', A2, { providerId: DOC, weekday, startTime: '12:00', endTime: '16:00', slotMinutes: 30 })))
await call('POST', '/appointments/schedules', A, { providerId: DOC2, weekday, startTime: '08:00', endTime: '12:00', slotMinutes: 30 })

// ── Reservas simultáneas del mismo cupo ──────────────────────────
const pts = await Promise.all([1, 2, 3, 4, 5, 6].map(() => patient()))
const race = await Promise.all(pts.map(p => book(p, DOC, at('09:00'))))
check('6 simultaneous bookings of the same slot: exactly 1 succeeds, the rest 409', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 5, race.map(r => r.status).join(','))

// ── Paciente con dos citas a la misma hora ───────────────────────
const P = await patient()
check('patient booked with doctor 1 at 10:00', ok(await book(P, DOC, at('10:00'))))
const twice = await book(P, DOC2, at('10:00'))
check('same patient, another doctor, overlapping time → 409', twice.status === 409 && /paciente ya tiene una cita que se cruza/.test(twice.message), fmt(twice))
check('same patient, non-overlapping time → ok', ok(await book(P, DOC2, at('10:30'))))

// ── La BD lo garantiza aunque se salte la API ────────────────────
const Q = await patient()
check('DB: provider overlap in ANOTHER facility is rejected', /ex_appointments_provider_overlap/.test(insertSql(F2, Q, DOC, at('09:10'), at('09:40'))))
check('DB: patient overlap is rejected', /ex_appointments_patient_overlap/.test(insertSql(F2, P, DOC2, at('10:05'), at('10:20'))))
check('DB: back-to-back appointments are allowed (ranges are half-open)', insertSql(F1, Q, DOC, at('09:30'), at('10:00')) !== 'OK' ? false : true)
check('DB: a new appointment cannot start in another status', /must start as scheduled/.test(insertSql(F1, Q, DOC2, at('11:00'), at('11:30'), 'completed')))

// ── Máquina de estados ───────────────────────────────────────────
const appt = race.find(ok)?.data?.id
const upd = set => sqlErr(`update appointments set ${set} where id='${appt}'`)
check('DB: cannot delete an appointment', /cannot be deleted/.test(sqlErr(`delete from appointments where id='${appt}'`)))
check('DB: cannot change patient or provider', /identity/.test(upd(`provider_user_id='${DOC2}'`)))
check('DB: scheduled → completed is not a valid transition', /Invalid appointment transition/.test(upd(`status='completed'`)))
check('DB: cancelling without reason is rejected', /requires a reason/.test(upd(`status='cancelled', canceled_at=now()`)))
const early = await call('PATCH', `/appointments/${appt}/check-in`, A)
check('API: check-in days before the appointment → 409', early.status === 409 && /day of the appointment/.test(early.message), fmt(early))
check('DB: scheduled → checked_in is allowed', upd(`status='checked_in'`) === 'OK')
check('DB: a checked-in appointment cannot be rescheduled', /Only a scheduled appointment can be rescheduled/.test(upd(`starts_at=starts_at + interval '1 hour', ends_at=ends_at + interval '1 hour'`)))
const cc = await call('PATCH', `/appointments/${appt}/cancel`, A, { reason: 'Paciente ya en consulta' })
check('API: cancelling a checked-in appointment → 409 (not 500)', cc.status === 409, fmt(cc))
check('API: complete a checked-in appointment', ok(await call('PATCH', `/appointments/${appt}/complete`, A)))
check('DB: completed is final', /can no longer change/.test(upd(`status='no_show'`)))

const P2 = await patient()
const b2 = await book(P2, DOC2, at('08:00'))
const cancelled = await call('PATCH', `/appointments/${b2.data.id}/cancel`, A, { reason: 'Paciente no puede asistir' })
check('API cancel of a scheduled appointment works', ok(cancelled) && cancelled.data.status === 'cancelled', fmt(cancelled))
check('the cancelled slot is free again', ok(await book(await patient(), DOC2, at('08:00'))))
check('a cancelled appointment cannot be rescheduled (API 409)', (await call('PATCH', `/appointments/${b2.data.id}/reschedule`, A, { startsAt: at('11:30') })).status === 409)
check('DB: a cancelled appointment cannot be reopened', /can no longer change/.test(sqlErr(`update appointments set status='scheduled', canceled_at=null, cancellation_reason=null where id='${b2.data.id}'`)))

// Reprogramar a un horario ocupado por otro (carrera resuelta por la BD).
const P3 = await patient(), P4 = await patient()
const x = await book(P3, DOC2, at('09:00')), y = await book(P4, DOC2, at('09:30'))
const [r1, r2] = await Promise.all([
  call('PATCH', `/appointments/${x.data.id}/reschedule`, A, { startsAt: at('11:00') }),
  call('PATCH', `/appointments/${y.data.id}/reschedule`, A, { startsAt: at('11:00') })
])
check('two simultaneous reschedules into the same slot: one wins, the other 409', [r1, r2].filter(ok).length === 1 && [r1, r2].filter(r => r.status === 409).length === 1, `${r1.status},${r2.status}`)

// Borrar una agenda deja las citas pasadas/canceladas sin agenda (FK SET NULL) sin chocar con el guard.
const tmp = await call('POST', '/appointments/schedules', A, { providerId: DOC2, weekday: (weekday + 1) % 7, startTime: '14:00', endTime: '15:00', slotMinutes: 30 })
const nextDay = new Date(new Date(`${D}T12:00:00Z`).getTime() + 86400e3).toISOString().slice(0, 10)
const z = await book(await patient(), DOC2, at('14:00', nextDay))
await call('PATCH', `/appointments/${z.data.id}/cancel`, A, { reason: 'Agenda cerrada ese día' })
const del = await call('DELETE', `/appointments/schedules/${tmp.data.id}`, A)
check('deleting a schedule with a cancelled appointment works (schedule_id → null)', ok(del) && sql(`select coalesce(schedule_id::text,'null') from appointments where id='${z.data.id}'`) === 'null', fmt(del))

// ── Punto 2: cuadrícula de cupos, pasado, medianoche ─────────────
const P5 = await patient()
const misaligned = await book(P5, DOC2, at('09:10'))
check('start off the slot grid → 400', misaligned.status === 400 && /slot of the schedule/.test(misaligned.message), fmt(misaligned))
check('duration not a multiple of the slot → 400', (await book(P5, DOC2, at('11:30'), 45)).status === 400)
const long = await book(P5, DOC2, at('11:30'), 60)
check('appointment ending after the schedule → 409', long.status === 409 && /terminaría después del fin del horario/.test(long.message), fmt(long))
const def = await call('POST', '/appointments', A, { patientId: P5, providerId: DOC2, startsAt: at('11:30') })
check('without duration: exactly one slot', ok(def) && (new Date(def.data.endsAt) - new Date(def.data.startsAt)) === 30 * 60e3, fmt(def))
check('booking in the past → 400', (await book(P5, DOC2, new Date(Date.now() - 3600e3).toISOString())).status === 400)
check('rescheduling into the past → 400', (await call('PATCH', `/appointments/${def.data.id}/reschedule`, A, { startsAt: new Date(Date.now() - 3600e3).toISOString() })).status === 400)
const night = (weekday + 2) % 7
const nightDay = new Date(new Date(`${D}T12:00:00Z`).getTime() + 2 * 86400e3).toISOString().slice(0, 10)
await call('POST', '/appointments/schedules', A, { providerId: DOC3, weekday: night, startTime: '22:00', endTime: '23:30', slotMinutes: 30 })
const midnight = await book(await patient(), DOC3, at('23:00', nightDay), 60)
check('appointment that would cross midnight past the schedule end → 409 (no time wrap-around)', midnight.status === 409, fmt(midnight))

// ── Punto 2: llegada el mismo día, carreras de estado, inasistencia ──
const nowLocal = new Date(Date.now() - 5 * 3600e3) // America/Bogota
const today = nowLocal.toISOString().slice(0, 10)
const todayWd = nowLocal.getUTCDay()
await call('POST', '/appointments/schedules', A, { providerId: DOC3, weekday: todayWd, startTime: '00:00', endTime: '23:30', slotMinutes: 30 })
const nextSlotMin = Math.floor((nowLocal.getUTCHours() * 60 + nowLocal.getUTCMinutes()) / 30) * 30 + 30
if (nextSlotMin + 30 <= 23 * 60 + 30) {
  const hhmm = `${String(Math.floor(nextSlotMin / 60)).padStart(2, '0')}:${String(nextSlotMin % 60).padStart(2, '0')}`
  const t1 = await book(await patient(), DOC3, at(hhmm, today))
  check('same-day booking in the next slot', ok(t1), fmt(t1))
  const [ciR, ccR] = await Promise.all([
    call('PATCH', `/appointments/${t1.data.id}/check-in`, A),
    call('PATCH', `/appointments/${t1.data.id}/cancel`, A, { reason: 'Cancelación simultánea' })
  ])
  const final = sql(`select status || '|' || coalesce(cancellation_reason,'') from appointments where id='${t1.data.id}'`)
  check('check-in vs cancel at the same time: exactly one wins, the other 409, state consistent',
    [ciR, ccR].filter(ok).length === 1 && [ciR, ccR].filter(r => r.status === 409).length === 1 && (final === 'checked_in|' || final === 'cancelled|Cancelación simultánea'), `${ciR.status},${ccR.status} ${final}`)
  check('no-show before the appointment time → 409', (await call('PATCH', `/appointments/${t1.data.id}/no-show`, A)).status === 409)
} else check('same-day checks skipped (too close to midnight)', true)
const PP = await patient()
const pastId = sql(`insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by) values ('${T.id}','${F1}','${PP}','${DOC3}', now() - interval '2 hours', now() - interval '90 minutes','scheduled','${ADMIN}') returning id`).match(/[0-9a-f-]{36}/)[0]
const ns = await call('PATCH', `/appointments/${pastId}/no-show`, A)
check('no-show after the appointment time', ok(ns) && ns.data.status === 'no_show', fmt(ns))
check('complete a scheduled (not checked-in) appointment → 409', (await call('PATCH', `/appointments/${def.data.id}/complete`, A)).status === 409)

// ── Punto 2: agendas con citas futuras ───────────────────────────
const sch = (await call('GET', `/appointments/schedules?providerId=${DOC2}`, A)).data.find(x => x.weekday === weekday)
check('deactivating a schedule with upcoming appointments → 409', (await call('PATCH', `/appointments/schedules/${sch.id}`, A, { status: 'inactive' })).status === 409)
check('deleting a schedule with upcoming appointments → 409', (await call('DELETE', `/appointments/schedules/${sch.id}`, A)).status === 409)
check('schedule length must be whole slots → 400', (await call('POST', '/appointments/schedules', A, { providerId: DOC3, weekday: (weekday + 3) % 7, startTime: '08:00', endTime: '08:45', slotMinutes: 30 })).status === 400)

// ── Punto 3: tope de citas del portal bajo concurrencia ──────────
const spec = (await call('POST', '/directory/specialties', A, { code: 'MG', name: 'Medicina general' })).data?.id
const prof = await call('POST', '/directory/providers', A, { userId: DOC3, displayName: 'Dra. Local', professionalTitle: 'Medicina general', acceptsOnlineBooking: true, specialtyIds: [spec] })
check('provider profile for online booking', ok(prof), fmt(prof))
// Día del portal: el domingo queda reservado para la agenda de Nueva York (prueba del cambio de horario, más abajo).
const pOffset = [4, 5, 6].find(k => ![0, todayWd].includes((weekday + k) % 7))
const pw = (weekday + pOffset) % 7
const pDay = new Date(new Date(`${D}T12:00:00Z`).getTime() + pOffset * 86400e3).toISOString().slice(0, 10)
await call('POST', '/appointments/schedules', A, { providerId: DOC3, weekday: pw, startTime: '08:00', endTime: '12:00', slotMinutes: 30 })
await call('POST', '/portal/auth/register', null, { hospitalSlug: 'ap', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '8999', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const PT = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
check('portal patient signed in', !!PT)
const slots = ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30']
const portalBook = (hhmm, extra = {}) => call('POST', '/portal/appointments', PT, { providerId: DOC3, facilityId: F1, startsAt: at(hhmm, pDay), ...extra })
check('portal: a duration other than one slot → 400', (await portalBook('08:00', { durationMinutes: 60 })).status === 400)
check('portal: start off the grid → 400', (await portalBook('08:10')).status === 400)
const burst = await Promise.all(slots.map(h => portalBook(h)))
const pid = sql(`select id from patients where identification='8999'`)
const upcoming = Number(sql(`select count(*) from appointments where patient_id='${pid}' and status='scheduled' and starts_at >= now()`))
check('8 simultaneous portal bookings: exactly 5 succeed (the cap), 3 rejected with 409', burst.filter(ok).length === 5 && burst.filter(r => r.status === 409).length === 3 && upcoming === 5, `${burst.map(r => r.status).join(',')} upcoming=${upcoming}`)
const firstOk = burst.find(ok)
await call('PATCH', `/portal/appointments/${firstOk.data.id}/cancel`, PT, { reason: 'Ya no la necesito' })
check('after cancelling one, the patient can book again', ok(await portalBook(slots[burst.findIndex(r => !ok(r))])))
check('and the cap applies again', (await portalBook(slots[burst.findIndex(r => r === firstOk)])).status === 409)
const mine = await call('GET', '/portal/appointments?scope=upcoming', PT)
check('portal appointments carry the directory profile (to list slots when rescheduling)', ok(mine) && mine.data.length > 0 && mine.data.every(x => x.providerProfileId === prof.data.id), fmt(mine))
check('portal appointments carry the facility time zone', ok(mine) && mine.data.every(x => x.facilityTimezone === 'America/Bogota'), fmt(mine))

// ── Punto 4: disponibilidad con fecha local de la sede y horario de verano ──
const F3 = (await call('POST', '/iam/facilities', A, { name: 'NY', code: 'NY', timezone: 'America/New_York' })).data?.id
const F4 = (await call('POST', '/iam/facilities', A, { name: 'KI', code: 'KI', timezone: 'Pacific/Kiritimati' })).data?.id
const doc3Mid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'local@t.test').id
for (const f of [F3, F4]) {
  await call('POST', `/iam/memberships/${doc3Mid}/facilities`, A, { facilityId: f })
  await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: f })
}
A = await ctx('admin@t.test', T.id, F1)
const A3 = await ctx('admin@t.test', T.id, F3), A4 = await ctx('admin@t.test', T.id, F4)
check('facilities with their own time zones', sql(`select timezone from facilities where id='${F3}'`) === 'America/New_York')
const nySchedule = await call('POST', '/appointments/schedules', A3, { providerId: DOC3, weekday: 0, startTime: '08:00', endTime: '09:00', slotMinutes: 30 })
check('NY schedule on Sundays 08:00–09:00', ok(nySchedule), fmt(nySchedule))
const avail = (facilityId, from, to) => call('GET', `/directory/providers/${prof.data.id}/availability?facilityId=${facilityId}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`, A)
const dst = await avail(F3, '2027-03-07', '2027-03-14')
const dstStarts = (dst.data?.slots ?? []).map(x => new Date(x.startsAt).toISOString())
check('slots before the DST change are 08:00 EST (13:00Z)', dstStarts.includes('2027-03-07T13:00:00.000Z') && dstStarts.includes('2027-03-07T13:30:00.000Z'), JSON.stringify(dstStarts))
check('slots after the DST change are 08:00 EDT (12:00Z)', dstStarts.includes('2027-03-14T12:00:00.000Z') && dstStarts.includes('2027-03-14T12:30:00.000Z') && dstStarts.length === 4, JSON.stringify(dstStarts))
const dstBook = await call('POST', '/appointments', A3, { patientId: await patient(), providerId: DOC3, startsAt: '2027-03-14T12:00:00.000Z' })
check('the 08:00 EDT slot shown by availability is bookable', ok(dstBook), fmt(dstBook))
check('the UTC hour that was 08:00 before DST (13:00Z = 09:00 EDT) is outside the schedule', !ok(await call('POST', '/appointments', A3, { patientId: await patient(), providerId: DOC3, startsAt: '2027-03-14T13:00:00.000Z' })))
check('a booked slot disappears from availability', !((await avail(F3, '2027-03-14', '2027-03-14')).data?.slots ?? []).some(x => new Date(x.startsAt).toISOString() === '2027-03-14T12:00:00.000Z'))
const staffAvail = await call('GET', `/appointments/availability?providerId=${DOC3}&from=2027-03-14&to=2027-03-14`, A3)
check('staff availability: only the current facility, with its time zone, minus the booked slot',
  ok(staffAvail) && staffAvail.data.slots.length === 1 && staffAvail.data.slots[0].timezone === 'America/New_York' && new Date(staffAvail.data.slots[0].startsAt).toISOString() === '2027-03-14T12:30:00.000Z', fmt(staffAvail))
check('availability slots (directory) also carry the facility time zone', (dst.data?.slots ?? []).every(x => x.timezone === 'America/New_York'))
check('staff availability without providerId → 400', (await call('GET', '/appointments/availability', A3)).status === 400)
const kiToday = sql(`select (now() at time zone 'Pacific/Kiritimati')::date`)
const kiAvail = await avail(F4)
check('without "from", the window starts on the facility\'s local date (UTC+14), not the server\'s', ok(kiAvail) && kiAvail.data.from === kiToday, `${kiAvail.data?.from} vs ${kiToday}`)
const before = (await avail(F1, D, D)).data?.slots ?? []
check('the provider is free at 10:00 in F1 before', before.some(x => new Date(x.startsAt).toISOString() === at('10:00')))
check('provider busy at 10:00 in ANOTHER facility (F2)', insertSql(F2, await patient(), DOC3, at('10:00'), at('10:30')) === 'OK')
const after = (await avail(F1, D, D)).data?.slots ?? []
check('availability in F1 no longer offers 10:00 (taken in F2)', !after.some(x => new Date(x.startsAt).toISOString() === at('10:00')) && after.length === before.length - 1, `${before.length} -> ${after.length}`)
check('window over the maximum → 400', (await avail(F3, '2027-03-01', '2027-04-15')).status === 400)

// ── Auditoría ────────────────────────────────────────────────────
const audited = sql(`select string_agg(distinct action, ',' order by action) from audit_logs where resource_type='appointment' and tenant_id='${T.id}'`)
check('appointment creation, reschedule and state changes are audited', audited === 'CREATE,STATE_CHANGE,UPDATE', audited)
check('every API state change left an audit row', Number(sql(`select count(*) from audit_logs where resource_type='appointment' and action='STATE_CHANGE' and tenant_id='${T.id}'`)) >= 4)

report()
