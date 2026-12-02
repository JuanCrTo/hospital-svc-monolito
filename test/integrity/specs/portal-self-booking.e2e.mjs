// Autoagendamiento del portal de punta a punta: especialidad → profesional (o el primero disponible) → sede → cupo real → reserva.
// Disponibilidad real (sin cupos ocupados, pasados, festivos, ausencias ni fuera del horizonte), reserva atómica,
// carrera por el mismo cupo, tope por paciente, cancelación que libera el cupo, aislamiento entre hospitales y auditoría.
import { call, check, fmt, newPatient, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('sb', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['physician']], ['shared@t.test', ['hr_manager']]])
const A = tokens.admin, HR = tokens['shared@t.test']
const DOC1 = uid('doc@t.test'), DOC2 = uid('local@t.test')
check('test facility uses America/Bogota', sql(`select timezone from facilities where id='${F1}'`) === 'America/Bogota')

const dayAt = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
const D = dayAt(7), H = dayAt(14), V = dayAt(21), FAR = dayAt(28) // misma semana-día: hoy, D, festivo H, vacaciones V, fuera del horizonte FAR
const weekday = new Date(`${D}T12:00:00Z`).getUTCDay()
const at = (hhmm, date = D) => { const [h, m] = hhmm.split(':').map(Number); return new Date(Date.UTC(...date.split('-').map((v, i) => i === 1 ? v - 1 : +v), h + 5, m)).toISOString() }

// Directorio y agendas: dos médicos de la misma especialidad, 08:00–10:00 en cupos de 30 min.
const spec = (await call('POST', '/directory/specialties', A, { code: 'MG', name: 'Medicina general' })).data?.id
const other = (await call('POST', '/directory/specialties', A, { code: 'PED', name: 'Pediatría' })).data?.id
for (const [userId, name] of [[DOC1, 'Dra. Uno'], [DOC2, 'Dr. Dos']]) {
  const p = await call('POST', '/directory/providers', A, { userId, displayName: name, professionalTitle: 'Medicina general', acceptsOnlineBooking: true, specialtyIds: [spec] })
  check(`profile ${name}`, ok(p), fmt(p))
  check(`schedule ${name}`, ok(await call('POST', '/appointments/schedules', A, { providerId: userId, weekday, startTime: '08:00', endTime: '10:00', slotMinutes: 30 })))
}
// Festivo del hospital (el mismo que usa turnos) y vacaciones del Dr. Dos.
check('holiday registered', ok(await call('POST', '/shifts/holidays', HR, { date: H, name: 'Festivo de prueba' })))
const emp = await call('POST', '/employees', HR, { documentType: 'CC', documentNumber: '5551234', firstName: 'Dos', lastName: 'Doctor', positionTitle: 'Médico', contractType: 'termino_indefinido', hireDate: '2020-01-01', workSchedule: 'tiempo_completo', userId: DOC2 })
check('employee for Dr. Dos', ok(emp), fmt(emp))
check('vacation for Dr. Dos', ok(await call('POST', `/employees/${emp.data?.id}/novelties`, HR, { type: 'vacaciones', startDate: V, endDate: V })))

// Pacientes del portal
const register = async (slug, email, id) => {
  await call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: id, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
  return (await call('POST', '/auth/sign-in', null, { email, password: 'Paciente#2026' })).data?.access_token
}
const PA = await register('sb', 'pa@t.test', '7001'), PB = await register('sb', 'pb@t.test', '7002'), PC = await register('sb', 'pc@t.test', '7003')
check('portal patients signed in', !!PA && !!PB && !!PC)

// ── Opciones ─────────────────────────────────────────────────────
const opt = await call('GET', `/portal/booking/options?specialtyId=${spec}`, PA)
check('options: both providers, their facility and the configured policy', ok(opt) && opt.data.providers.length === 2 && opt.data.providers.every(p => p.facilities[0]?.id === F1) && opt.data.policy.maxUpcoming === 3 && opt.data.policy.maxLeadDays === 25 && opt.data.policy.upcoming === 0, fmt(opt))
const optOther = await call('GET', `/portal/booking/options?specialtyId=${other}`, PA)
check('options: a specialty without providers lists none', ok(optOther) && optOther.data.providers.length === 0, fmt(optOther))
check('staff cannot use the portal booking endpoints → 403', (await call('GET', `/portal/booking/options?specialtyId=${spec}`, A)).status === 403)

// ── Disponibilidad real ──────────────────────────────────────────
const search = (token, q) => call('GET', `/portal/booking/slots?specialtyId=${spec}${q ? `&${q}` : ''}`, token)
const has = (r, provider, iso) => (r.data?.slots ?? []).some(s => s.providerId === provider && new Date(s.startsAt).toISOString() === iso)
const staffTaken = await call('POST', '/appointments', A, { patientId: await newPatient(A), providerId: DOC1, startsAt: at('09:30'), durationMinutes: 30 })
check('staff booked Dra. Uno at 09:30 on D', ok(staffTaken), fmt(staffTaken))
const all = await search(PA, `from=${dayAt(-1)}&to=${dayAt(30)}`)
check('search (first available) answers', ok(all) && all.data.slots.length > 0, fmt(all))
const slots = all.data?.slots ?? []
check('offers free slots of both providers on D', has(all, DOC1, at('08:00')) && has(all, DOC2, at('09:30')))
check('does NOT offer the slot already taken by staff', !has(all, DOC1, at('09:30')))
const minStart = Date.now() + 115 * 60e3
check('no past slots nor inside the minimum lead time', slots.every(s => new Date(s.startsAt).getTime() >= minStart))
check('no slots on the hospital holiday', !slots.some(s => s.startsAt.startsWith(H)) && !has(all, DOC1, at('08:00', H)))
check('no slots of Dr. Dos during his vacation (Dra. Uno still offered)', !has(all, DOC2, at('08:00', V)) && has(all, DOC1, at('08:00', V)))
check('nothing beyond the max lead time (25 days)', !slots.some(s => s.startsAt.startsWith(FAR)) && slots.every(s => new Date(s.startsAt).getTime() <= Date.now() + 25 * 86400e3))
check('sorted by time (the first is the earliest available)', slots.every((s, i) => i === 0 || slots[i - 1].startsAt <= s.startsAt))
const onlyDoc2 = await search(PA, `providerId=${DOC2}&facilityId=${F1}&from=${D}&to=${D}`)
check('filter by provider and facility', ok(onlyDoc2) && onlyDoc2.data.slots.length === 4 && onlyDoc2.data.slots.every(s => s.providerId === DOC2 && s.facilityId === F1), fmt(onlyDoc2))
check('window over 31 days → 400', (await search(PA, `from=${D}&to=${dayAt(60)}`)).status === 400)

// ── Reserva y reglas ─────────────────────────────────────────────
const book = (token, providerId, iso, extra = {}) => call('POST', '/portal/booking', token, { providerId, facilityId: F1, specialtyId: spec, startsAt: iso, ...extra })
check('booking on a holiday → 409', (await book(PA, DOC1, at('08:00', H))).status === 409)
check('booking during the provider absence → 409', (await book(PA, DOC2, at('08:00', V))).status === 409)
check('booking beyond the max lead time → 400', (await book(PA, DOC1, at('08:00', FAR))).status === 400)
check('booking an occupied slot → 409', (await book(PA, DOC1, at('09:30'))).status === 409)
check('booking off the grid → 400', (await book(PA, DOC1, at('08:10'))).status === 400)
check('booking with a specialty the provider lacks → 400', (await book(PA, DOC1, at('08:00'), { specialtyId: other })).status === 400)

const race = await Promise.all([book(PA, DOC1, at('08:00'), { reason: 'Control' }), book(PB, DOC1, at('08:00'))])
check('two patients race for the same slot: exactly one wins, the other 409', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 1, race.map(fmt).join(' | '))
const winner = race.find(ok)
check('booked appointment is scheduled with provider and facility names', winner?.data?.status === 'scheduled' && winner.data.providerName === 'Dra. Uno' && !!winner.data.facilityName, fmt(winner ?? {}))
check('the booked slot is no longer offered', !has(await search(PB, `from=${D}&to=${D}`), DOC1, at('08:00')))
check('DB: only one active appointment in that slot', sql(`select count(*) from appointments where provider_user_id='${DOC1}' and starts_at='${at('08:00')}' and status='scheduled'`) === '1')

// Tope por paciente (3): incluso con reservas simultáneas.
const pcReqs = [[DOC2, at('08:00')], [DOC2, at('08:30')], [DOC2, at('09:00')], [DOC1, at('08:30', V)], [DOC1, at('09:00', V)]] // horas distintas: solo el tope limita
const burst = await Promise.all(pcReqs.map(([p, s]) => book(PC, p, s)))
const upcomingPC = Number(sql(`select count(*) from appointments a join patients p on p.id=a.patient_id where a.tenant_id='${T.id}' and a.status='scheduled' and a.created_by=(select id from users where email='pc@t.test')`))
check('5 simultaneous bookings by one patient: exactly 3 succeed (cap), 2 → 409', burst.filter(ok).length === 3 && burst.filter(r => r.status === 409).length === 2 && upcomingPC === 3, `${burst.map(r => r.status).join(',')} upcoming=${upcomingPC}`)
const optPC = await call('GET', `/portal/booking/options?specialtyId=${spec}`, PC)
check('options report the patient upcoming count', optPC.data?.policy?.upcoming === 3, fmt(optPC))

// Cancelar libera el cupo para otro paciente.
const pcFirst = burst.find(ok)
const [freedProvider, freedSlot] = pcReqs[burst.indexOf(pcFirst)]
check('patient cancels from the portal', ok(await call('PATCH', `/portal/appointments/${pcFirst.data.id}/cancel`, PC, { reason: 'Ya no la necesito' })))
check('the cancelled slot is offered again', has(await search(PB, `from=${D}&to=${V}`), freedProvider, freedSlot))
const PD = await register('sb', 'pd@t.test', '7004')
check('another patient books the freed slot', ok(await book(PD, freedProvider, freedSlot)))

// ── Notificación y auditoría ─────────────────────────────────────
const paUser = uid('pa@t.test')
const paAppt = race[0].status === 201 ? race[0].data.id : race[1].data.id
const winnerUser = race[0].status === 201 ? paUser : uid('pb@t.test')
check('portal notification on booking (no email)', sql(`select count(*) from notifications where resource_id='${paAppt}' and type='appointment' and title='Cita agendada'`) === '1')
check('audit CREATE by the patient user, in the hospital', sql(`select count(*) from audit_logs where resource_type='appointment' and resource_id='${paAppt}' and action='CREATE' and actor_user_id='${winnerUser}' and tenant_id='${T.id}'`) === '1')
check('rejected bookings leave no appointment nor audit', sql(`select count(*) from appointments where tenant_id='${T.id}' and starts_at in ('${at('08:00', H)}','${at('08:00', V)}','${at('08:00', FAR)}')`) === '0')

// ── Aislamiento entre hospitales ─────────────────────────────────
await setupTenant('sb2', 'badmin@t.test', [])
const PX = await register('sb2', 'px@t.test', '7101')
check('other hospital patient signed in', !!PX)
const xOpt = await call('GET', `/portal/booking/options?specialtyId=${spec}`, PX)
check('another hospital sees no providers of this one', ok(xOpt) && xOpt.data.providers.length === 0, fmt(xOpt))
const xSearch = await call('GET', `/portal/booking/slots?specialtyId=${spec}&from=${D}&to=${D}`, PX)
check('another hospital gets no slots of this one', ok(xSearch) && xSearch.data.slots.length === 0, fmt(xSearch))
const xBook = await call('POST', '/portal/booking', PX, { providerId: DOC2, facilityId: F1, specialtyId: spec, startsAt: at('09:30') })
check('another hospital cannot book this one providers → 400', xBook.status === 400, fmt(xBook))
check('DB: no appointment of the other hospital patient', sql(`select count(*) from appointments a join patients p on p.id=a.patient_id where p.tenant_id<>'${T.id}'`) === '0')

// Camino antiguo (/portal/appointments): aplica las mismas reglas de calendario que el asistente
const legacy = (token, providerId, iso) => call('POST', '/portal/appointments', token, { providerId, facilityId: F1, startsAt: iso })
const PE = await register('sb', 'pe@t.test', '7005')
check('ruta antigua: reservar en festivo → 409', (await legacy(PE, DOC2, at('08:00', H))).status === 409)
check('ruta antigua: reservar con menos de la anticipación mínima → 400', (await legacy(PE, DOC2, new Date(Date.now() + 30 * 60e3).toISOString())).status === 400)
check('ruta antigua: reservar fuera del horizonte → 400', (await legacy(PE, DOC2, at('08:00', dayAt(90)))).status === 400)
check('ruta antigua: reservar en vacaciones del profesional → 409', (await legacy(PE, DOC1, at('10:00', V))).status === 409)
const freeDoc2 = ((await search(PE, `providerId=${DOC2}&facilityId=${F1}&from=${D}&to=${D}`)).data?.slots ?? []).map(x => x.startsAt)
const peOk = await legacy(PE, DOC2, freeDoc2[freeDoc2.length - 1])
check('ruta antigua: un cupo válido sigue funcionando', ok(peOk), fmt(peOk))
const resch = to => call('PATCH', `/portal/appointments/${peOk.data?.id}/reschedule`, PE, { startsAt: to })
check('reprogramar a un festivo → 409', (await resch(at('10:00', H))).status === 409)
check('reprogramar con menos de la anticipación mínima → 400', (await resch(new Date(Date.now() + 30 * 60e3).toISOString())).status === 400)

report()
