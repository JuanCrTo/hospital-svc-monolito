// Consultorios: catálogo por sede, estado con historial, asignación a agendas y citas (sin romper la reserva sin consultorio),
// restricciones de BD saltándose la API, concurrencia, disponibilidad/ocupación, portal, aislamiento y auditoría.
import { appSql, call, check, ctx, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('rm', 'admin@t.test', [['doc@t.test', ['physician']], ['shared@t.test', ['physician']], ['local@t.test', ['physician']], ['dir@t.test', ['admissions']]])
let A = tokens.admin
const DOC = uid('doc@t.test'), DOC2 = uid('shared@t.test'), DOC3 = uid('local@t.test'), ADMIN = uid('admin@t.test')
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1)
let A2 = await ctx('admin@t.test', T.id, F2)
const READER = tokens['dir@t.test'], PHYS = tokens['doc@t.test']

const D = new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10)
const weekday = new Date(`${D}T12:00:00Z`).getUTCDay()
const plus = n => new Date(new Date(`${D}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10)
const at = (hhmm, date = D) => { const [h, m] = hhmm.split(':').map(Number); return new Date(Date.UTC(...date.split('-').map((v, i) => i === 1 ? v - 1 : +v), h + 5, m)).toISOString() }
let seq = 0
const patient = async () => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(7100 + ++seq), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const mk = (code, extra = {}, token = A) => call('POST', '/rooms', token, { code, name: `Consultorio ${code}`, roomType: 'general_consultation', ...extra })
const book = (patientId, providerId, startsAt, extra = {}) => call('POST', '/appointments', A, { patientId, providerId, startsAt, durationMinutes: 30, ...extra })
const sched = (providerId, wd, startTime, endTime, extra = {}, token = A) => call('POST', '/appointments/schedules', token, { providerId, weekday: wd, startTime, endTime, slotMinutes: 30, ...extra })
const insertSql = (facility, patientId, providerId, from, to, roomId) =>
  sqlErr(`insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by, room_id) values ('${T.id}','${facility}','${patientId}','${providerId}','${from}','${to}','scheduled','${ADMIN}',${roomId ? `'${roomId}'` : 'null'})`)

// ── Catálogo y permisos ──────────────────────────────────────────
const dept = await call('POST', '/iam/departments', A, { facilityId: F1, name: 'Consulta externa', code: 'CE' })
const deptF2 = await call('POST', '/iam/departments', A, { facilityId: F2, name: 'Consulta externa 2', code: 'CE' })
const r1 = await mk('c-101', { departmentId: dept.data?.id, floor: '1', location: 'Ala norte', capacity: 2, equipment: ['Camilla', 'Tensiómetro', 'Camilla'], isAccessible: true })
check('create room (code upper-cased, equipment de-duplicated)', ok(r1) && r1.data.code === 'C-101' && r1.data.equipment.length === 2 && r1.data.status === 'active', fmt(r1))
const R1 = r1.data.id
check('duplicate code in the same facility (case-insensitive) → 409', (await mk('C-101')).status === 409)
check('same code in another facility is fine', ok(await mk('C-101', {}, A2)))
check('invalid type → 400', (await mk('X-1', { roomType: 'bodega' })).status === 400)
check('department of another facility → 400', (await mk('X-2', { departmentId: deptF2.data?.id })).status === 400)
check('capacity 0 → 400', (await mk('X-3', { capacity: 0 })).status === 400)
check('admissions (read only) can list rooms', (await call('GET', '/rooms', READER)).status === 200)
check('admissions cannot create rooms → 403', (await mk('X-4', {}, READER)).status === 403)
check('physician cannot change a room status → 403', (await call('PATCH', `/rooms/${R1}/status`, PHYS, { status: 'maintenance', reason: 'x' })).status === 403)
check('physician cannot update a room → 403', (await call('PATCH', `/rooms/${R1}`, PHYS, { name: 'Z' })).status === 403)
check('no token → 401', (await call('GET', '/rooms', null)).status === 401)
const upd = await call('PATCH', `/rooms/${R1}`, A, { name: 'Consultorio 101 (norte)', capacity: 3 })
check('update room data', ok(upd) && upd.data.name === 'Consultorio 101 (norte)' && upd.data.capacity === 3, fmt(upd))
check('the code cannot be sent in an update (whitelist) → 400', (await call('PATCH', `/rooms/${R1}`, A, { code: 'NEW' })).status === 400)
check('DB: the code is immutable', /identity/.test(sqlErr(`update rooms set code='ZZ' where id='${R1}'`)))
const R2 = (await mk('C-102', { roomType: 'procedures' })).data.id
const R3 = (await mk('C-103', { roomType: 'dental' })).data.id

// ── Agendas con consultorio ──────────────────────────────────────
check('DOC schedule 08–12 in C-101', ok(await sched(DOC, weekday, '08:00', '12:00', { roomId: R1 })))
const clash = await sched(DOC3, weekday, '10:00', '11:00', { roomId: R1 })
check('another provider\'s schedule in the same room at an overlapping time → 409 with the room message', clash.status === 409 && /room is already assigned/.test(clash.message), fmt(clash))
check('adjacent schedule in the same room (12–14) is fine', ok(await sched(DOC2, weekday, '12:00', '14:00', { roomId: R1 })))
check('schedule with a room of ANOTHER facility → 400', (await sched(DOC3, weekday, '10:00', '11:00', { roomId: (await mk('F2-1', {}, A2)).data.id })).status === 400)
check('schedule with an unknown room → 400', (await sched(DOC3, weekday, '10:00', '11:00', { roomId: '00000000-0000-4000-8000-000000000000' })).status === 400)
check('schedules without room still work (DOC2 08–12, DOC3 08–12)', ok(await sched(DOC2, weekday, '08:00', '12:00')) && ok(await sched(DOC3, weekday, '08:00', '12:00')))
const sDoc = (await call('GET', `/appointments/schedules?providerId=${DOC}`, A)).data.find(s => s.weekday === weekday)
check('schedule response carries roomId', sDoc.roomId === R1, JSON.stringify(sDoc))

// ── Citas: herencia, explícito y sin consultorio ─────────────────
const P1 = await patient()
const a1 = await book(P1, DOC, at('09:00'))
check('booking in a schedule with a room inherits it', ok(a1) && a1.data.roomId === R1, fmt(a1))
const a0 = await book(await patient(), DOC2, at('09:00'))
check('booking in a schedule WITHOUT room works exactly as before (roomId null)', ok(a0) && a0.data.roomId === null, fmt(a0))
const busyRoom = await book(await patient(), DOC3, at('09:00'), { roomId: R1 })
check('explicit room already taken at that time → 409 with a clear message', busyRoom.status === 409 && /consultorio ya está reservado/.test(busyRoom.message), fmt(busyRoom))
check('explicit room of another facility → 400', (await book(await patient(), DOC3, at('09:00'), { roomId: (await call('GET', '/rooms', A2)).data[0].id })).status === 400)
const exp = await book(await patient(), DOC3, at('09:00'), { roomId: R2 })
check('explicit room in a schedule without room', ok(exp) && exp.data.roomId === R2, fmt(exp))
// Carrera: el mismo consultorio y la misma hora, varios profesionales/pacientes.
const racers = await Promise.all([DOC2, DOC3, DOC2, DOC3, DOC2, DOC3].map(async p => book(await patient(), p, at('10:00'), { roomId: R2 })))
check('6 simultaneous bookings of the same room and hour: exactly 1 wins, 5 are 409 (never 500)', racers.filter(ok).length === 1 && racers.filter(r => r.status === 409).length === 5, racers.map(r => r.status).join(','))
// Carrera real entre profesionales distintos (sin choque por profesional ni por paciente).
const [pa, pb] = [await patient(), await patient()]
const duo = await Promise.all([book(pa, DOC2, at('11:00'), { roomId: R3 }), book(pb, DOC3, at('11:00'), { roomId: R3 })])
check('two different providers, same room and hour, simultaneously: one wins, one 409', duo.filter(ok).length === 1 && duo.filter(r => r.status === 409).length === 1, duo.map(r => r.status).join(','))

// ── La BD lo garantiza aunque se salte la API ────────────────────
const Q = await patient()
check('DB: overlapping appointments in the same room are rejected', /ex_appointments_room_overlap/.test(insertSql(F1, Q, ADMIN, at('09:10'), at('09:20'), R1)))
check('DB: back-to-back appointments in the same room are allowed', insertSql(F1, Q, ADMIN, at('09:30'), at('10:00'), R1) === 'OK')
check('DB: appointment with a room of another facility is rejected (composite FK)', /fk_appointments_room/.test(insertSql(F1, await patient(), DOC3, at('11:30'), at('12:00'), (await call('GET', '/rooms', A2)).data[0].id)))
check('DB: overlapping active schedules in the same room are rejected', /ex_provider_schedules_room_overlap/.test(sqlErr(`insert into provider_schedules (tenant_id, facility_id, provider_user_id, weekday, start_time, end_time, slot_minutes, status, room_id) values ('${T.id}','${F1}','${ADMIN}',${weekday},'11:00','11:30',30,'active','${R1}')`)))
check('DB: an INACTIVE schedule may overlap (the constraint only covers active ones)', sqlErr(`insert into provider_schedules (tenant_id, facility_id, provider_user_id, weekday, start_time, end_time, slot_minutes, status, room_id) values ('${T.id}','${F1}','${ADMIN}',${weekday},'19:00','19:30',30,'inactive','${R1}')`) === 'OK')
check('DB: the room of an appointment cannot be removed', /cannot be removed/.test(sqlErr(`update appointments set room_id=null where id='${a1.data.id}'`)))
check('DB: the room of a checked-in appointment cannot change', (() => { const id = sql(`insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by, room_id) values ('${T.id}','${F1}','${Q}','${DOC3}', now() + interval '3 days', now() + interval '3 days 30 minutes','scheduled','${ADMIN}','${R3}') returning id`).match(/[0-9a-f-]{36}/)[0]; sql(`update appointments set status='checked_in' where id='${id}'`); return /Only a scheduled appointment can change room/.test(sqlErr(`update appointments set room_id='${R2}' where id='${id}'`)) })())

// ── Máquina de estados e historial ───────────────────────────────
const up = set => sqlErr(`update rooms set ${set} where id='${R3}'`)
check('DB: a status change without reason is rejected', /requires a reason/.test(up(`status='maintenance'`)))
const R5 = (await mk('C-105')).data.id
const up5 = set => sqlErr(`update rooms set ${set} where id='${R5}'`)
check('DB: active → maintenance with reason is allowed', up5(`status='maintenance', status_reason='Pintura'`) === 'OK')
check('DB: maintenance → inactive is allowed', up5(`status='inactive', status_reason='Cierre definitivo'`) === 'OK')
check('DB: inactive → maintenance is invalid', /Invalid room transition/.test(up5(`status='maintenance', status_reason='x'`)))
check('DB: status_until only applies to maintenance', /chk_rooms_status_until/.test(up5(`status_until=now() + interval '1 day'`)))
check('DB: a room cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from rooms where id='${R5}'`)))
check('DB: a new room cannot start in another status', /must start as active/.test(sqlErr(`insert into rooms (tenant_id, facility_id, code, name, room_type, status) values ('${T.id}','${F1}','ZZ-9','x','other','inactive')`)))
check('DB: the history is append-only', /(immutable|cannot be modified|append)/i.test(sqlErr(`update room_status_history set reason='x' where room_id='${R5}'`)) && /(immutable|cannot be modified|append)/i.test(sqlErr(`delete from room_status_history where room_id='${R5}'`)))
check('app role cannot delete rooms or touch the history', /permission denied/.test(appSql('delete from rooms')) && /permission denied/.test(appSql('update room_status_history set reason=1')) && /permission denied/.test(appSql('delete from room_status_history')))
check('app role without a hospital context cannot read or write rooms (RLS)', /row-level security/.test(appSql(`insert into rooms (tenant_id, facility_id, code, name, room_type) values ('${T.id}','${F1}','RLS-1','x','other')`)))
const h5 = await call('GET', `/rooms/${R5}/history`, A)
check('history lists initial state + both changes with reasons', ok(h5) && h5.data.length === 3 && h5.data[0].toStatus === 'active' && h5.data[1].reason === 'Pintura' && h5.data[2].toStatus === 'inactive', fmt(h5))

// Estado por API
const mnt = await call('PATCH', `/rooms/${R1}/status`, A, { status: 'maintenance', reason: 'Cambio de piso' })
check('maintenance with assigned schedules and future appointments → 409 stating how many and which', mnt.status === 409 && /2 active schedule\(s\).*[0-9a-f-]{36}.*upcoming appointment\(s\)/.test(mnt.message), fmt(mnt))
check('…and the room stays active', sql(`select status from rooms where id='${R1}'`) === 'active')
check('inactivating it is rejected the same way', (await call('PATCH', `/rooms/${R1}/status`, A, { status: 'inactive', reason: 'Cierre' })).status === 409)
check('status change without reason → 400', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'maintenance' })).status === 400)
check('blank reason → 400', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'maintenance', reason: '   ' })).status === 400)
check('same status → 409', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'active', reason: 'x' })).status === 409)
check('until in the past → 400', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'maintenance', reason: 'x', until: '2020-01-01T00:00:00Z' })).status === 400)
check('until outside maintenance → 400', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'inactive', reason: 'x', until: at('08:00') })).status === 400)
// R3 tiene una cita futura (la carrera de 11:00 y la de check-in): se cancela todo antes.
for (const r of (await call('GET', `/rooms/${R3}`, A)).data.upcomingAppointments) {
  if (r.status === 'scheduled') await call('PATCH', `/appointments/${r.id}/cancel`, A, { reason: 'Liberar consultorio' })
}
sql(`update appointments set status='completed' where room_id='${R3}' and status='checked_in'`)
const until = new Date(Date.now() + 5 * 86400e3).toISOString()
const m3 = await call('PATCH', `/rooms/${R3}/status`, A, { status: 'maintenance', reason: 'Mantenimiento de aire', until })
check('empty room goes to maintenance with reason and validity', ok(m3) && m3.data.status === 'maintenance' && m3.data.statusReason === 'Mantenimiento de aire' && m3.data.statusUntil, fmt(m3))
const toMaint = await book(await patient(), DOC3, at('11:30'), { roomId: R3 })
check('a room in maintenance receives no new appointments → 409', toMaint.status === 409 && /maintenance/.test(toMaint.message), fmt(toMaint))
check('…nor schedules (API)', (await sched(DOC3, (weekday + 5) % 7, '08:00', '09:00', { roomId: R3 })).status === 409)
check('DB: …nor appointments or schedules inserted directly', /cannot receive new assignments/.test(insertSql(F1, await patient(), DOC3, at('11:30'), at('12:00'), R3)) && /cannot receive new assignments/.test(sqlErr(`insert into provider_schedules (tenant_id, facility_id, provider_user_id, weekday, start_time, end_time, slot_minutes, status, room_id) values ('${T.id}','${F1}','${DOC3}',${(weekday + 5) % 7},'08:00','09:00',30,'active','${R3}')`)))
const listM = await call('GET', '/rooms?status=maintenance', A)
check('list filter by status', ok(listM) && listM.data.length === 1 && listM.data[0].id === R3, fmt(listM))
check('availability of a room in maintenance has no free slots', ok(await call('GET', `/rooms/${R3}/availability?from=${D}&to=${D}`, A)) && (await call('GET', `/rooms/${R3}/availability?from=${D}&to=${D}`, A)).data.status === 'maintenance')
check('reactivate the room', (await call('PATCH', `/rooms/${R3}/status`, A, { status: 'active', reason: 'Mantenimiento terminado' })).data?.status === 'active')
check('after reactivation it is assignable again', ok(await book(await patient(), DOC3, at('11:30'), { roomId: R3 })))
const h3 = (await call('GET', `/rooms/${R3}/history`, A)).data
check('history of C-103: initial, maintenance (with validity), active', h3.length === 3 && h3[1].toStatus === 'maintenance' && h3[1].validUntil && h3[2].toStatus === 'active', JSON.stringify(h3))

// ── Asignar y poner en mantenimiento a la vez ────────────────────
const mixed = []
for (let i = 0; i < 6; i++) {
  const room = (await mk(`RC-${i}`)).data.id
  const patientId = await patient()
  const [bk, st] = await Promise.all([
    book(patientId, DOC3, at(`${8 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, plus(2 + i)), { roomId: room }),
    call('PATCH', `/rooms/${room}/status`, A, { status: i % 2 ? 'inactive' : 'maintenance', reason: 'Carrera' })
  ])
  mixed.push({ bk, st, room })
}
// DOC3 solo tiene agenda el día de D; se reserva en ese día de la semana (sin agenda → 409 por agenda).
const raceRooms = []
for (let i = 0; i < 6; i++) {
  const room = (await mk(`RD-${i}`)).data.id
  const patientId = await patient()
  const slot = at(`${8 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, plus(7 * 2))
  const [bk, st] = await Promise.all([
    book(patientId, DOC3, slot, { roomId: room }),
    call('PATCH', `/rooms/${room}/status`, A, { status: i % 2 ? 'inactive' : 'maintenance', reason: 'Carrera' })
  ])
  raceRooms.push({ bk, st, room })
}
const noServerError = [...mixed, ...raceRooms].every(x => x.bk.status < 500 && x.st.status < 500)
const consistent = raceRooms.every(({ bk, st, room }) => {
  const status = sql(`select status from rooms where id='${room}'`)
  const appts = Number(sql(`select count(*) from appointments where room_id='${room}' and status in ('scheduled','checked_in')`))
  return (ok(bk) ? status === 'active' && appts === 1 && st.status === 409 : status !== 'active' && appts === 0 && ok(st))
})
check('booking vs maintenance/inactivation of the same room (6 rounds): never 500, exactly one wins, state consistent', noServerError && consistent && raceRooms.every(x => ok(x.bk) !== ok(x.st)), raceRooms.map(x => `${x.bk.status}/${x.st.status}`).join(' '))
const scheduleRace = []
for (let i = 0; i < 5; i++) {
  const room = (await mk(`RS-${i}`)).data.id
  const [sc, st] = await Promise.all([sched(DOC2, (weekday + 1) % 7, '15:00', '16:00', { roomId: room }), call('PATCH', `/rooms/${room}/status`, A, { status: 'maintenance', reason: 'Carrera de agenda' })])
  if (ok(sc)) await call('DELETE', `/appointments/schedules/${sc.data.id}`, A) // libera la hora para la siguiente ronda
  scheduleRace.push({ sc, st, room, status: sql(`select status from rooms where id='${room}'`) })
}
check('schedule assignment vs maintenance (5 rounds): never 500, exactly one wins, consistent', scheduleRace.every(x => x.sc.status < 500 && x.st.status < 500 && ok(x.sc) !== ok(x.st) && (ok(x.sc) ? x.status === 'active' : x.status === 'maintenance')), scheduleRace.map(x => `${x.sc.status}/${x.st.status}/${x.status}`).join(' '))

// ── Cambios de consultorio en agendas ────────────────────────────
check('changing the room of a schedule with upcoming appointments in it → 409', (await call('PATCH', `/appointments/schedules/${sDoc.id}`, A, { roomId: R2 })).status === 409)
check('removing the room of a schedule with upcoming appointments in it → 409', (await call('PATCH', `/appointments/schedules/${sDoc.id}`, A, { roomId: null })).status === 409)
const s2 = (await call('GET', `/appointments/schedules?providerId=${DOC2}`, A)).data.find(s => s.roomId === R1)
const move = await call('PATCH', `/appointments/schedules/${s2.id}`, A, { roomId: R3 })
check('moving a schedule without appointments to another room', ok(move) && move.data.roomId === R3, fmt(move))
check('…and clearing it', (await call('PATCH', `/appointments/schedules/${s2.id}`, A, { roomId: null })).data?.roomId === null)
check('schedule room changes are audited', Number(sql(`select count(*) from audit_logs where resource_type='provider_schedule' and tenant_id='${T.id}'`)) >= 3)

// ── Reprogramar y cancelar ───────────────────────────────────────
const rs = await call('PATCH', `/appointments/${a1.data.id}/reschedule`, A, { startsAt: at('10:30') })
check('rescheduling keeps the room of the schedule', ok(rs) && rs.data.roomId === R1, fmt(rs))
const rs2 = await call('PATCH', `/appointments/${a0.data.id}/reschedule`, A, { startsAt: at('08:00'), roomId: R2 })
check('rescheduling with an explicit room', ok(rs2) && rs2.data.roomId === R2, fmt(rs2))
check('rescheduling into a busy room → 409', (await call('PATCH', `/appointments/${a0.data.id}/reschedule`, A, { startsAt: at('09:00') })).status === 409)
check('cancel frees the room for others', ok(await call('PATCH', `/appointments/${a0.data.id}/cancel`, A, { reason: 'Libera' })) && ok(await book(await patient(), DOC3, at('08:00'), { roomId: R2 })))

// ── Disponibilidad ───────────────────────────────────────────────
const av = await call('GET', `/rooms/${R1}/availability?from=${D}&to=${D}`, A)
const w = av.data?.windows?.find(x => x.startsAt === at('08:00'))
const mins = list => list.reduce((sum, x) => sum + (Date.parse(x.endsAt) - Date.parse(x.startsAt)) / 60000, 0)
check('availability: window 08:00–12:00 local (America/Bogota) of the room schedule', ok(av) && av.data.timezone === 'America/Bogota' && w && w.endsAt === at('12:00'), fmt(av))
check('availability: busy + free cover the window and never overlap', w && mins(w.busy) + mins(w.free) === 240 && w.free.every(f => w.busy.every(b => Date.parse(f.endsAt) <= Date.parse(b.startsAt) || Date.parse(f.startsAt) >= Date.parse(b.endsAt))), JSON.stringify(w))
check('availability: the rescheduled appointment appears busy', w.busy.some(b => b.appointmentId === a1.data.id && b.startsAt === at('10:30')))
check('availability: window over 31 days → 400', (await call('GET', `/rooms/${R1}/availability?from=${D}&to=${plus(40)}`, A)).status === 400)
check('availability: malformed date → 400', (await call('GET', `/rooms/${R1}/availability?from=2026-13-45`, A)).status === 400)
check('availability: other facility → 404', (await call('GET', `/rooms/${R1}/availability`, A2)).status === 404)
// La disponibilidad del profesional respeta el consultorio: DOC3 toma R1 a las 10:00 y DOC (dueño de la agenda de R1) deja de ofrecer ese cupo.
const docBefore = (await call('GET', `/appointments/availability?providerId=${DOC}&from=${D}&to=${D}`, A)).data.slots.map(x => new Date(x.startsAt).toISOString())
check('provider availability offers the 10:00 slot of a room-bound schedule', docBefore.includes(at('10:00')), JSON.stringify(docBefore))
check('DOC3 takes C-101 at 10:00', ok(await book(await patient(), DOC3, at('10:00'), { roomId: R1 })))
const docAfter = (await call('GET', `/appointments/availability?providerId=${DOC}&from=${D}&to=${D}`, A)).data.slots.map(x => new Date(x.startsAt).toISOString())
check('…and provider availability no longer offers it (same logic as the booking)', !docAfter.includes(at('10:00')) && docAfter.length === docBefore.length - 1)
const refuse = await book(await patient(), DOC, at('10:00'))
check('…which is exactly what the booking says (409 room already booked)', refuse.status === 409 && /consultorio ya está reservado/.test(refuse.message), fmt(refuse))

// ── Otra zona horaria (Nueva York, cambio de horario de verano) ──
const F3 = (await call('POST', '/iam/facilities', A, { name: 'NY', code: 'NY', timezone: 'America/New_York' })).data?.id
const doc3Mid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'local@t.test').id
await call('POST', `/iam/memberships/${doc3Mid}/facilities`, A, { facilityId: F3 })
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F3 })
A = await ctx('admin@t.test', T.id, F1)
const A3 = await ctx('admin@t.test', T.id, F3)
A2 = await ctx('admin@t.test', T.id, F2) // la asignación de F3 cambió la versión de permisos
const ny = (await mk('NY-1', {}, A3)).data.id
check('NY schedule on Sundays 08:00–09:00 in the NY room', ok(await sched(DOC3, 0, '08:00', '09:00', { roomId: ny }, A3)))
const nav = await call('GET', `/rooms/${ny}/availability?from=2027-03-07&to=2027-03-14`, A3)
check('availability windows follow the facility zone through the DST change (13:00Z before, 12:00Z after)',
  ok(nav) && nav.data.timezone === 'America/New_York' && nav.data.windows.map(x => x.startsAt).join() === '2027-03-07T13:00:00.000Z,2027-03-14T12:00:00.000Z', JSON.stringify(nav.data?.windows?.map(x => x.startsAt)))
const nyBook = await call('POST', '/appointments', A3, { patientId: await patient(), providerId: DOC3, startsAt: '2027-03-14T12:00:00.000Z' })
check('booking in the NY schedule inherits the NY room', ok(nyBook) && nyBook.data.roomId === ny, fmt(nyBook))
const nav2 = await call('GET', `/rooms/${ny}/availability?from=2027-03-14&to=2027-03-14`, A3)
check('NY availability: busy 12:00Z, free 12:30Z–13:00Z', nav2.data.windows[0].busy.length === 1 && nav2.data.windows[0].free.length === 1 && nav2.data.windows[0].free[0].startsAt === '2027-03-14T12:30:00.000Z', JSON.stringify(nav2.data.windows[0]))

// ── Ocupación ────────────────────────────────────────────────────
const ut = await call('GET', `/rooms/utilization?from=${D}&to=${D}&roomId=${R1}`, A)
const wk = ut.data?.rooms?.[0]?.weeks?.[0]
const availSql = Number(sql(`select coalesce(sum(extract(epoch from end_time - start_time)/60),0) from provider_schedules where room_id='${R1}' and status='active' and weekday=${weekday}`))
const bookedSql = Number(sql(`select coalesce(sum(extract(epoch from ends_at - starts_at)/60),0) from appointments where room_id='${R1}' and status in ('scheduled','checked_in','completed') and (starts_at at time zone 'America/Bogota')::date='${D}'`))
check('utilization: available and booked minutes match the database', ok(ut) && wk && wk.availableMinutes === availSql && wk.bookedMinutes === bookedSql && availSql > 0 && bookedSql > 0, JSON.stringify(ut.data))
check('utilization: percentage = booked / available', wk.utilizationPct === Math.round((bookedSql / availSql) * 1000) / 10 && ut.data.rooms[0].totals.utilizationPct === wk.utilizationPct)
const utAll = await call('GET', `/rooms/utilization?from=${D}&to=${plus(13)}`, A)
check('utilization of every room of the facility over two weeks (rooms without schedules → null %)', ok(utAll) && utAll.data.rooms.length >= 10 && utAll.data.rooms.some(r => r.totals.utilizationPct === null) && utAll.data.rooms.find(r => r.roomId === R1).weeks.length >= 1, fmt(utAll))
check('utilization window over 92 days → 400', (await call('GET', `/rooms/utilization?from=${D}&to=${plus(120)}`, A)).status === 400)
check('utilization excludes other facilities (NY room not in F1)', !utAll.data.rooms.some(r => r.roomId === ny))

// ── Consulta: filtros y detalle ──────────────────────────────────
check('filter by type', (await call('GET', '/rooms?roomType=dental', A)).data.map(r => r.id).join() === R3)
check('filter by department', (await call('GET', `/rooms?departmentId=${dept.data.id}`, A)).data.map(r => r.id).join() === R1)
check('search by code or name', (await call('GET', '/rooms?search=c-102', A)).data.map(r => r.id).join() === R2)
const freeAt = await call('GET', `/rooms?availableAt=${encodeURIComponent(at('10:30'))}&durationMinutes=30`, A)
check('availableAt: C-101 (booked 10:30) is not listed, a free active room is', ok(freeAt) && !freeAt.data.some(r => r.id === R1) && freeAt.data.some(r => r.id === R2) && freeAt.data.every(r => r.status === 'active'), fmt(freeAt))
const freeAt2 = await call('GET', `/rooms?availableAt=${encodeURIComponent(at('11:00'))}&durationMinutes=30`, A)
check('availableAt: after the booking ends, the room is listed again; inactive rooms never are', ok(freeAt2) && freeAt2.data.some(r => r.id === R1) && !freeAt2.data.some(r => r.id === R5), fmt(freeAt2))
const det = await call('GET', `/rooms/${R1}`, A)
check('detail: schedules and upcoming appointments', ok(det) && det.data.schedules.length >= 1 && det.data.upcomingAppointments.length >= 2 && det.data.upcomingAppointments.every(x => ['scheduled', 'checked_in'].includes(x.status)), fmt(det))
check('detail of a room of another facility → 404', (await call('GET', `/rooms/${R1}`, A2)).status === 404)
check('invalid id → 400', (await call('GET', '/rooms/abc', A)).status === 400)
check('the facility list only shows its own rooms', (await call('GET', '/rooms', A2)).data.every(r => r.facilityId === F2))

// ── Portal sin regresiones ───────────────────────────────────────
const spec = (await call('POST', '/directory/specialties', A, { code: 'MG', name: 'Medicina general' })).data?.id
const prof = await call('POST', '/directory/providers', A, { userId: DOC3, displayName: 'Dra. Local', professionalTitle: 'Medicina general', acceptsOnlineBooking: true, specialtyIds: [spec] })
check('provider profile for online booking', ok(prof), fmt(prof))
const pw = (weekday + 3) % 7, pDay = plus(3)
const portalRoom = (await mk('C-PORTAL')).data.id
check('DOC3 schedule with room for the portal day', ok(await sched(DOC3, pw, '08:00', '10:00', { roomId: portalRoom })))
await call('POST', '/portal/auth/register', null, { hospitalSlug: 'rm', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '8998', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const PT = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
check('portal patient signed in', !!PT)
const pbk = await call('POST', '/portal/appointments', PT, { providerId: DOC3, facilityId: F1, startsAt: at('08:00', pDay) })
check('portal booking works without any room parameter and takes the schedule room', ok(pbk) && sql(`select room_id from appointments where id='${pbk.data.id}'`) === portalRoom, fmt(pbk))
check('portal cannot choose a room (unknown field → 400)', (await call('POST', '/portal/appointments', PT, { providerId: DOC3, facilityId: F1, startsAt: at('08:30', pDay), roomId: R1 })).status === 400)
const pr = await call('PATCH', `/portal/appointments/${pbk.data.id}/reschedule`, PT, { startsAt: at('09:00', pDay) })
check('portal reschedule keeps the room', ok(pr) && sql(`select room_id from appointments where id='${pbk.data.id}'`) === portalRoom, fmt(pr))
check('a staff booking at 08:00 (the portal patient moved to 09:00) is accepted', ok(await book(await patient(), DOC3, at('08:00', pDay))))
check('portal cancel works', ok(await call('PATCH', `/portal/appointments/${pbk.data.id}/cancel`, PT, { reason: 'Ya no la necesito' })))
const pm = await call('PATCH', `/rooms/${portalRoom}/status`, A, { status: 'maintenance', reason: 'Portal' })
check('the portal room still holds the staff appointment (08:00 inherits the room) → maintenance refused', pm.status === 409, fmt(pm))

// ── Aislamiento entre hospitales ─────────────────────────────────
const { tokens: other } = await setupTenant('rn', 'badmin@t.test', [])
const OB = other.admin
check('other hospital sees none of our rooms', (await call('GET', '/rooms', OB)).data.length === 0)
check('other hospital: detail / status / availability → 404', (await call('GET', `/rooms/${R1}`, OB)).status === 404 && (await call('PATCH', `/rooms/${R1}/status`, OB, { status: 'maintenance', reason: 'x' })).status === 404 && (await call('GET', `/rooms/${R1}/availability`, OB)).status === 404)
check('other hospital can reuse the same code', ok(await mk('C-101', {}, OB)))
check('other hospital cannot book in our room (400)', (await call('POST', '/appointments', OB, { patientId: '00000000-0000-4000-8000-000000000000', providerId: DOC3, roomId: R1, startsAt: at('09:00') })).status >= 400)
check('other hospital history → 404', (await call('GET', `/rooms/${R1}/history`, OB)).status === 404)

// ── Auditoría ────────────────────────────────────────────────────
const audited = sql(`select string_agg(distinct action, ',' order by action) from audit_logs where resource_type='room' and tenant_id='${T.id}'`)
check('room creation, edits and status changes are audited', audited === 'CREATE,STATE_CHANGE,UPDATE', audited)
check('every API status change left an audit row with the reason', Number(sql(`select count(*) from audit_logs where resource_type='room' and action='STATE_CHANGE' and tenant_id='${T.id}' and after_summary->>'reason' is not null`)) >= 8)
check('appointments booked with a room record it in the audit trail', Number(sql(`select count(*) from audit_logs where resource_type='appointment' and action='CREATE' and tenant_id='${T.id}' and after_summary->>'roomId' = '${R1}'`)) >= 1)

report()
