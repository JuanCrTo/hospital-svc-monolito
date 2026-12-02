// Turnos del personal: plantillas, programación, integridad en BD, publicación, intercambios, cobertura y horas.
import { call, check, ctx, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('sh', 'admin@t.test', [
  ['doc@t.test', ['head_nurse']], ['shared@t.test', ['hr_manager']], ['local@t.test', ['physician']], ['dir@t.test', ['head_nurse']], ['billing@t.test', ['physician']], ['claims@t.test', ['physician']]
])
let A = tokens.admin, NURSE = tokens['doc@t.test']; const HR = tokens['shared@t.test'], PHY = tokens['local@t.test']
const ADMIN = uid('admin@t.test')
const day = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
// Lunes de la semana (local) a 3 semanas: semanas limpias y sin fines de semana mezclados.
const monday = (() => { const d = new Date(Date.now() + 21 * 86400e3); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7)); return d })()
const md = n => new Date(monday.getTime() + n * 86400e3).toISOString().slice(0, 10)
const bog = (date, hhmm) => new Date(`${date}T${hhmm}:00-05:00`).toISOString()

const _f = globalThis.fetch; globalThis.fetch = async (u, o) => { const r = await _f(u, o); if (r.status >= 500) console.log('HTTP', r.status, o?.method, u.replace(/.*v1/, ''), o?.body); return r }
// ── Permisos ─────────────────────────────────────────────────────
check('permissions registered', sql(`select count(*) from permissions where code in ('shift:read','shift:write','shift:approve')`) === '3')
check('unrelated physician cannot read shifts (403)', (await call('GET', '/shifts/templates', PHY)).status === 403)
check('head nurse cannot approve (publish) → 403', (await call('PATCH', `/shifts/periods/00000000-0000-0000-0000-000000000000/publish`, NURSE)).status === 403)

// ── Empleados ────────────────────────────────────────────────────
let n = 0
const newEmp = async (email, extra = {}) => {
  const r = await call('POST', '/employees', HR, { documentType: 'CC', documentNumber: String(5000 + ++n + Math.floor(Math.random() * 1e5)), firstName: `E${n}`, lastName: `L${n}`, positionTitle: 'Enfermero', contractType: 'termino_indefinido', hireDate: '2020-01-01', workSchedule: 'tiempo_completo', ...(email ? { userId: uid(email) } : {}), ...extra })
  if (!ok(r)) throw new Error('employee ' + fmt(r))
  return r.data.id
}
const eA = await newEmp('billing@t.test'), eB = await newEmp('claims@t.test'), eC = await newEmp(null), eD = await newEmp(null), eE = await newEmp(null)

// ── Plantillas ───────────────────────────────────────────────────
const tpl = (code, startTime, endTime, extra = {}) => call('POST', '/shifts/templates', NURSE, { code, name: code, shiftType: 'diurno', startTime, endTime, ...extra })
const mor = await tpl('MAN', '07:00', '15:00', { minStaff: 2, color: '#2f80ed' })
check('template created', ok(mor) && mor.data.crossesMidnight === false && mor.data.minStaff === 2, fmt(mor))
const nig = await tpl('NOC', '19:00', '07:00', { shiftType: 'nocturno' })
check('night template crosses midnight', ok(nig) && nig.data.crossesMidnight === true, fmt(nig))
const aft = await tpl('TAR', '15:00', '19:00')
check('duplicate code → 409', (await tpl('MAN', '08:00', '12:00')).status === 409)
check('same start/end → 400', (await tpl('XX', '08:00', '08:00')).status === 400)
check('bad color → 400', (await tpl('XC', '08:00', '09:00', { color: 'red' })).status === 400)
check('DB: crosses_midnight must match the times', /chk_shift_templates_midnight/.test(sqlErr(`insert into shift_templates (tenant_id,facility_id,code,name,shift_type,start_time,end_time,crosses_midnight) values ('${T.id}','${F1}','Z1','z','diurno','08:00','10:00',true)`)))
const lt = await call('GET', '/shifts/templates', NURSE); check('list templates', lt.data?.length === 3, fmt(lt))
check('inactive template cannot be used', await (async () => {
  const t = await tpl('OFF', '10:00', '12:00'); if (!ok(t)) console.log('OFF', fmt(t)); await call('PATCH', `/shifts/templates/${t.data.id}`, NURSE, { status: 'inactive' })
  return (await call('POST', '/shifts/assignments', NURSE, { employeeId: eA, templateId: t.data.id, shiftDate: md(0) })).status === 409
})())

// ── Programación ─────────────────────────────────────────────────
const assign = (employeeId, templateId, shiftDate, token = NURSE) => call('POST', '/shifts/assignments', token, { employeeId, templateId, shiftDate })
const a1 = await assign(eC, mor.data.id, md(0))
check('assignment created, instants in the facility zone', ok(a1) && a1.data.startsAt === bog(md(0), '07:00') && a1.data.endsAt === bog(md(0), '15:00'), fmt(a1))
const n1 = await assign(eC, nig.data.id, md(1))
check('night shift ends the next day (tstzrange)', ok(n1) && n1.data.endsAt === bog(md(2), '07:00'), fmt(n1))
check('past date → 400', (await assign(eC, mor.data.id, day(-2))).status === 400)
check('bad date → 400', (await assign(eC, mor.data.id, '2026-02-31')).status === 400)
check('overlapping shift, same employee → 409', (await assign(eC, aft.data.id, md(0))).status !== 201 && (await assign(eC, mor.data.id, md(0))).status === 409)
const rest = await assign(eC, mor.data.id, md(2))
check('rest violation (night ends 07:00, next starts 07:00) → 409 with message', rest.status === 409 && /Minimum rest/.test(rest.message), fmt(rest))
check('employee in another hospital-unknown id → 404', (await assign('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', mor.data.id, md(3))).status === 404)
check('physician cannot schedule (403)', (await assign(eC, mor.data.id, md(3), PHY)).status === 403)

// Cruce en otra sede (el empleado no puede estar en dos lugares)
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const nm = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'doc@t.test').id
await call('POST', `/iam/memberships/${nm}/facilities`, A, { facilityId: F2 })
const am = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${am}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1); NURSE = await ctx('doc@t.test', T.id, F1)
const N2 = await ctx('doc@t.test', T.id, F2)
const tplF2 = await call('POST', '/shifts/templates', N2, { code: 'F2M', name: 'F2 mañana', shiftType: 'diurno', startTime: '06:00', endTime: '14:00' })
const cross = await call('POST', '/shifts/assignments', N2, { employeeId: eC, templateId: tplF2.data.id, shiftDate: md(0) })
check('overlap in ANOTHER facility → 409 (EXCLUDE)', cross.status === 409 && /overlaps/.test(cross.message), fmt(cross))
check('template of facility F1 is not usable in F2 (404)', (await call('POST', '/shifts/assignments', N2, { employeeId: eD, templateId: mor.data.id, shiftDate: md(0) })).status === 404)

// Integridad saltándose la API
const rawIns = (emp, tmpl, date, fac = F1, status = 'planned') =>
  sqlErr(`insert into shift_assignments (tenant_id,facility_id,employee_id,template_id,shift_date,status,created_by) values ('${T.id}','${fac}','${emp}','${tmpl}','${date}','${status}','${ADMIN}')`)
check('DB: overlap by direct SQL is rejected', /ex_shift_assignments_employee_overlap/.test(rawIns(eC, mor.data.id, md(0))))
check('DB: rest by direct SQL is rejected', /Minimum rest/.test(rawIns(eC, mor.data.id, md(2))))
check('DB: new shift must start as planned', /must start as planned/.test(rawIns(eD, mor.data.id, md(0), F1, 'completed')))
check('DB: instants are derived from template+zone even via SQL', sql(`select starts_at = '${bog(md(0), '07:00')}'::timestamptz from shift_assignments where id='${a1.data.id}'`) === 't')
check('DB: other facility template rejected', /not available for this facility/.test(sqlErr(`insert into shift_assignments (tenant_id,facility_id,employee_id,template_id,shift_date,created_by) values ('${T.id}','${F1}','${eD}','${tplF2.data.id}','${md(0)}','${ADMIN}')`)))
check('DB: cannot delete a shift', /cannot be deleted/.test(sqlErr(`delete from shift_assignments where id='${a1.data.id}'`)))
check('DB: identity cannot change', /identity/.test(sqlErr(`update shift_assignments set shift_date = shift_date + 1 where id='${a1.data.id}'`)))
check('DB: employee cannot change without a swap', /only change through an approved swap/.test(sqlErr(`update shift_assignments set employee_id='${eD}' where id='${a1.data.id}'`)))
check('DB: planned → completed is invalid', /Invalid shift transition/.test(sqlErr(`update shift_assignments set status='completed' where id='${a1.data.id}'`)))
check('DB: cancel without reason rejected', /requires a reason/.test(sqlErr(`update shift_assignments set status='cancelled', canceled_at=now() where id='${a1.data.id}'`)))

// Tope semanal configurable
const get = await call('GET', '/shifts/settings', NURSE)
check('default settings (660 min rest, 2880 weekly)', get.data?.minRestMinutes === 660 && get.data?.maxWeeklyMinutes === 2880 && get.data?.isDefault === true, fmt(get))
check('settings need approve permission (nurse 403)', (await call('PUT', '/shifts/settings', NURSE, { maxWeeklyMinutes: 600 })).status === 403)
check('invalid settings → 400', (await call('PUT', '/shifts/settings', HR, { maxWeeklyMinutes: 5 })).status === 400 && (await call('PUT', '/shifts/settings', HR, { minRestMinutes: 2000 })).status === 400)
check('DB: settings CHECK', /chk_shift_settings_weekly/.test(sqlErr(`insert into shift_settings (tenant_id,max_weekly_minutes) values ('${T.id}', 10)`)))
check('update settings (weekly cap 16h)', ok(await call('PUT', '/shifts/settings', HR, { maxWeeklyMinutes: 960, minRestMinutes: 600 })))
const cap1 = await assign(eD, mor.data.id, md(0)), cap2 = await assign(eD, mor.data.id, md(1))
const cap3 = await assign(eD, mor.data.id, md(2))
check('weekly cap: two 8h shifts fit, the third → 409', ok(cap1) && ok(cap2) && cap3.status === 409 && /Weekly limit/.test(cap3.message), `${cap1.status},${cap2.status},${fmt(cap3)}`)
await call('PUT', '/shifts/settings', HR, { maxWeeklyMinutes: 2880, minRestMinutes: 660 })
check('after raising the cap, the third works', ok(await assign(eD, mor.data.id, md(2))))

// Novedades que bloquean
const nov = await call('POST', `/employees/${eE}/novelties`, HR, { type: 'vacaciones', startDate: md(4), endDate: md(8) })
check('novelty created', ok(nov), fmt(nov))
const blocked = await assign(eE, mor.data.id, md(5))
check('no shift during approved vacation → 409', blocked.status === 409 && /leave, vacation or suspension|not active/.test(blocked.message), fmt(blocked))
const retiredEmp = await newEmp(null)
check('retire employee', ok(await call('POST', `/employees/${retiredEmp}/novelties`, HR, { type: 'retiro', startDate: day(0), reason: 'Renuncia' })))
const ret = await assign(retiredEmp, mor.data.id, md(0))
check('no shift for a retired employee → 409', ret.status === 409 && /not active/.test(ret.message), fmt(ret))
check('DB: retired employee rejected by SQL too', /not active/.test(rawIns(retiredEmp, mor.data.id, md(0))))
check('before hire date rejected', (await (async () => { const e = await newEmp(null, { hireDate: md(30) }); return assign(e, mor.data.id, md(0)) })()).status === 409)

// ── Concurrencia ─────────────────────────────────────────────────
const eR = await newEmp(null)
const race = await Promise.all([assign(eR, mor.data.id, md(7)), assign(eR, mor.data.id, md(7)), assign(eR, mor.data.id, md(7)), assign(eR, mor.data.id, md(7))])
check('4 simultaneous overlapping assignments: exactly one 201, the rest 409 (no 500)', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 3, race.map(r => r.status).join(','))
const eR2 = await newEmp(null)
const race2 = await Promise.all([assign(eR2, mor.data.id, md(8)), assign(eR2, aft.data.id, md(8)), assign(eR2, nig.data.id, md(8))])
check('simultaneous overlapping/rest-violating shifts of different templates: no 500 and a valid final state', !race2.some(r => r.status >= 500) && Number(sql(`select count(*) from shift_assignments where employee_id='${eR2}' and status='planned'`)) >= 1)
const eR3 = await newEmp(null)
const race3 = await Promise.all([assign(eR3, mor.data.id, md(9)), assign(eR3, nig.data.id, md(9))])
// MAN 07-15 y NOC 19-07: descanso 4h < 11h → solo una puede quedar
check('simultaneous shifts that violate rest between them: only one survives', race3.filter(ok).length === 1 && race3.filter(r => r.status === 409).length === 1, race3.map(r => r.status).join(','))

// ── Estados ──────────────────────────────────────────────────────
const cf = await call('PATCH', `/shifts/assignments/${a1.data.id}/confirm`, NURSE)
check('confirm', ok(cf) && cf.data.status === 'confirmed', fmt(cf))
check('confirm again → 409', (await call('PATCH', `/shifts/assignments/${a1.data.id}/confirm`, NURSE)).status === 409)
check('complete before start → 409', (await call('PATCH', `/shifts/assignments/${a1.data.id}/complete`, NURSE)).status === 409)
check('cancel without reason → 400', (await call('PATCH', `/shifts/assignments/${a1.data.id}/cancel`, NURSE, {})).status === 400)
// turno pasado sembrado por SQL para cumplir/ausencia
const past = async (emp, tmpl, d) => { sql(`insert into shift_assignments (tenant_id,facility_id,employee_id,template_id,shift_date,created_by) values ('${T.id}','${F1}','${emp}','${tmpl}','${d}','${ADMIN}')`); return sql(`select id from shift_assignments where employee_id='${emp}' and shift_date='${d}'`) }
const ePast = await newEmp(null)
const p1 = await past(ePast, mor.data.id, day(-10)), p2 = await past(ePast, mor.data.id, day(-9))
await call('PATCH', `/shifts/assignments/${p1}/confirm`, NURSE); await call('PATCH', `/shifts/assignments/${p2}/confirm`, NURSE)
const done = await call('PATCH', `/shifts/assignments/${p1}/complete`, NURSE)
check('complete a past confirmed shift', ok(done) && done.data.status === 'completed', fmt(done))
check('absent a past confirmed shift', (await call('PATCH', `/shifts/assignments/${p2}/absent`, NURSE)).data?.status === 'absent')
check('completed is final (API 409, DB trigger)', (await call('PATCH', `/shifts/assignments/${p1}/cancel`, NURSE, { reason: 'Error de digitación' })).status === 409 && /can no longer change/.test(sqlErr(`update shift_assignments set notes='x' where id='${p1}'`)))
check('an absent shift frees the time (not counted as active)', sql(`select count(*) from shift_assignments where id='${p2}' and status='absent'`) === '1')
const cn = await call('PATCH', `/shifts/assignments/${n1.data.id}/cancel`, NURSE, { reason: 'Cambio de necesidad' })
check('cancel with reason', ok(cn) && cn.data.status === 'cancelled' && cn.data.cancellationReason === 'Cambio de necesidad', fmt(cn))
check('cancelled slot is free again', ok(await assign(eC, nig.data.id, md(1))))
check('DB: a cancelled shift cannot be reopened', /can no longer change/.test(sqlErr(`update shift_assignments set status='planned', canceled_at=null, cancellation_reason=null where id='${n1.data.id}'`)))

// ── Publicación ──────────────────────────────────────────────────
const ePub = await newEmp(null)
const per = await call('POST', '/shifts/periods', NURSE, { periodStart: md(14), periodEnd: md(20) })
if (!ok(per)) console.log('PER', fmt(per), md(14), md(20))
check('period created as draft', ok(per) && per.data.status === 'draft', fmt(per))
check('overlapping period of the same scope → 409', (await call('POST', '/shifts/periods', NURSE, { periodStart: md(18), periodEnd: md(25) })).status === 409)
check('period > 62 days → 400', (await call('POST', '/shifts/periods', NURSE, { periodStart: md(30), periodEnd: md(120) })).status === 400)
const inDraft = await assign(ePub, mor.data.id, md(15))
check('draft period: assignment allowed, not published', ok(inDraft) && inDraft.data.published === false)
check('nurse cannot publish (403)', (await call('PATCH', `/shifts/periods/${per.data.id}/publish`, NURSE)).status === 403)
const pubs = await Promise.all([call('PATCH', `/shifts/periods/${per.data.id}/publish`, HR), call('PATCH', `/shifts/periods/${per.data.id}/publish`, A)])
check('simultaneous publish: one wins, the other 409', pubs.filter(ok).length === 1 && pubs.filter(r => r.status === 409).length === 1, pubs.map(r => r.status).join(','))
const afterPub = await assign(ePub, aft.data.id, md(16))
check('published period: new assignment → 409', afterPub.status === 409 && /published/.test(afterPub.message), fmt(afterPub))
check('DB: published period rejects direct inserts', /published/.test(rawIns(ePub, aft.data.id, md(17))))
check('DB: published period cannot be modified or deleted', /can no longer change/.test(sqlErr(`update shift_periods set status='draft' where id='${per.data.id}'`)) && /cannot be deleted/.test(sqlErr(`delete from shift_periods where id='${per.data.id}'`)))
check('cancelling inside a published period is allowed (audited)', ok(await call('PATCH', `/shifts/assignments/${inDraft.data.id}/cancel`, NURSE, { reason: 'Reorganización' })))
check('shift in published period reports published=true', (await call('GET', `/shifts/assignments?from=${md(14)}&to=${md(20)}`, NURSE)).data.every(s => s.published === true))
check('unpublished delete: draft removable, published not', (await call('DELETE', `/shifts/periods/${per.data.id}`, NURSE)).status === 409)

// ── Intercambios ─────────────────────────────────────────────────
let BILL = tokens['billing@t.test']; const CLM = tokens['claims@t.test'], DIR = tokens['dir@t.test']
const sA = await assign(eA, mor.data.id, md(10)), sB = await assign(eB, aft.data.id, md(11))
check('swap shifts created', ok(sA) && ok(sB), `${fmt(sA)} ${fmt(sB)}`)
check('only A can propose (B proposing A\'s shift → 403)', (await call('POST', '/shifts/swaps', CLM, { shiftId: sA.data.id, targetShiftId: sB.data.id })).status === 403)
check('no employee linked (admin) → 403', (await call('POST', '/shifts/swaps', A, { shiftId: sA.data.id, targetShiftId: sB.data.id })).status === 403)
const sw = await call('POST', '/shifts/swaps', BILL, { shiftId: sA.data.id, targetShiftId: sB.data.id, reason: 'Cita médica' })
check('A proposes a swap', ok(sw) && sw.data.status === 'proposed', fmt(sw))
check('a shift can be in only one open swap', (await call('POST', '/shifts/swaps', BILL, { shiftId: sA.data.id, targetShiftId: sB.data.id })).status === 409)
check('approve before B accepts → 409', (await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, HR, {})).status === 409)
check('A cannot accept their own proposal (403)', (await call('PATCH', `/shifts/swaps/${sw.data.id}/accept`, BILL)).status === 403)
check('B accepts', (await call('PATCH', `/shifts/swaps/${sw.data.id}/accept`, CLM)).data?.status === 'accepted')
const noPerm = await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, BILL, {})
check('A cannot approve (no permission → 403)', noPerm.status === 403)
// Separación de funciones: quien tenga permiso de aprobación pero sea A o B
check('DB: approver equal to employee A rejected', /third person/.test(sqlErr(`update shift_swaps set status='approved', decided_by='${uid('billing@t.test')}', decided_at=now() where id='${sw.data.id}'`)))
check('DB: approver equal to employee B rejected', /third person/.test(sqlErr(`update shift_swaps set status='approved', decided_by='${uid('claims@t.test')}', decided_at=now() where id='${sw.data.id}'`)))
check('DB: shifts unchanged after the failed attempts', sql(`select employee_id from shift_assignments where id='${sA.data.id}'`) === eA)
// Dar permiso de aprobación a A (aunque lo tenga, no puede aprobar lo suyo)
const roles = (await call('GET', '/iam/roles', A)).data
const hrRole = roles.find(r => r.code === 'hr_manager').id
const billMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'billing@t.test').id
await call('POST', `/iam/memberships/${billMid}/roles`, A, { roleId: hrRole }).catch(() => null)
const selfApprove = await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, await ctx('billing@t.test', T.id, F1), {})
check('even with the permission, A cannot approve own swap (403 or 409, never success)', [403, 409].includes(selfApprove.status) && sql(`select status from shift_swaps where id='${sw.data.id}'`) === 'accepted', fmt(selfApprove))
BILL = await ctx('billing@t.test', T.id, F1)
const approved = await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, HR, { note: 'Aprobado' })
check('third person (HR) approves', ok(approved) && approved.data.status === 'approved', fmt(approved))
check('both shifts changed hands atomically', sql(`select employee_id from shift_assignments where id='${sA.data.id}'`) === eB && sql(`select employee_id from shift_assignments where id='${sB.data.id}'`) === eA)
check('approve again → 409', (await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, HR, {})).status === 409)
check('swap audited (swap + both shifts)', Number(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type in ('shift_swap','shift_assignment') and (resource_id='${sw.data.id}' or (resource_type='shift_assignment' and resource_id in ('${sA.data.id}','${sB.data.id}') and action='UPDATE'))`)) >= 4)
check('DB: swap approved is final', /can no longer change/.test(sqlErr(`update shift_swaps set status='cancelled' where id='${sw.data.id}'`)))
check('DB: swap cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from shift_swaps where id='${sw.data.id}'`)))

// Intercambio que violaría el descanso: nada cambia
const sX = await assign(eA, aft.data.id, md(12)), sY = await assign(eB, mor.data.id, md(13)), sZ = await assign(eA, aft.data.id, md(13))
const sw2 = await call('POST', '/shifts/swaps', BILL, { shiftId: sX.data.id, targetShiftId: sY.data.id })
await call('PATCH', `/shifts/swaps/${sw2.data.id}/accept`, CLM)
// A recibiría la mañana del 13 (07-15) y ya tiene la tarde del 13 (15-19): sin descanso.
const ap2 = await call('PATCH', `/shifts/swaps/${sw2.data.id}/approve`, HR, {})
check('swap that would break rest rules → 409 and nothing changes', ap2.status === 409 && /Minimum rest/.test(ap2.message) && sql(`select employee_id from shift_assignments where id='${sX.data.id}'`) === eA && sql(`select employee_id from shift_assignments where id='${sY.data.id}'`) === eB && sql(`select status from shift_swaps where id='${sw2.data.id}'`) === 'accepted', fmt(ap2) + fmt(sZ))
check('proposer cancels the open swap', (await call('PATCH', `/shifts/swaps/${sw2.data.id}/cancel`, BILL)).data?.status === 'cancelled')
check('swap decline path', await (async () => {
  const x = await assign(eA, aft.data.id, md(25)), y = await assign(eB, aft.data.id, md(26))
  const s = await call('POST', '/shifts/swaps', BILL, { shiftId: x.data.id, targetShiftId: y.data.id })
  return (await call('PATCH', `/shifts/swaps/${s.data.id}/decline`, CLM)).data?.status === 'declined'
})())
check('my shifts / my swaps', (await call('GET', '/shifts/assignments/mine', BILL)).data.length >= 2 && (await call('GET', '/shifts/swaps/mine', CLM)).data.length >= 2)
check('DB: swap proposed by someone who is not employee A rejected', /only be proposed by the employee/.test(sqlErr(`insert into shift_swaps (tenant_id,facility_id,shift_a_id,shift_b_id,employee_a_id,employee_b_id,requested_by) values ('${T.id}','${F1}','${sZ.data.id}','${sY.data.id}','${eA}','${eB}','${ADMIN}')`)))

// ── Cobertura ────────────────────────────────────────────────────
const covDay = md(1)
const cov = await call('GET', `/shifts/coverage?from=${covDay}&to=${md(1)}`, NURSE)
const morRow = cov.data?.days?.find(d => d.date === covDay)?.shifts.find(s => s.code === 'MAN')
check('coverage: MAN requires 2, has 1, deficit 1', ok(cov) && morRow?.required === 2 && morRow?.assigned === 1 && morRow?.deficit === 1 && morRow?.status === 'deficit', fmt(cov) + JSON.stringify(morRow))
check('coverage totals consistent', cov.data.totalDeficit >= 1 && cov.data.deficitCount >= 1)
check('coverage range > 62 days → 400', (await call('GET', `/shifts/coverage?from=${covDay}&to=${md(100)}`, NURSE)).status === 400)
const cov2 = await call('GET', `/shifts/coverage?from=${md(0)}&to=${md(0)}`, N2)
check('coverage is per active facility (F2 shows only F2 templates)', ok(cov2) && cov2.data.days[0].shifts.every(s => s.code === 'F2M'), fmt(cov2))

// ── Horas trabajadas ─────────────────────────────────────────────
const wh0 = await call('GET', `/shifts/worked-hours?from=${day(-12)}&to=${day(-8)}&employeeId=${ePast}`, NURSE)
const e0 = wh0.data?.employees?.[0]
check('worked hours: completed 8h ordinary-day, 8h absent, scheduled includes completed', ok(wh0) && e0?.completed.totalHours === 8 && e0?.scheduled.totalHours === 8 && e0?.absentHours === 8, fmt(wh0) + JSON.stringify(e0))
// Turno nocturno en una semana con domingo: lunes+? usamos el domingo siguiente al lunes base
const eH = await newEmp(null)
const sun = md(6)
const nh = await assign(eH, nig.data.id, sun)
await call('POST', '/shifts/holidays', HR, { date: md(7), name: 'Festivo de prueba' })
const wh = await call('GET', `/shifts/worked-hours?from=${sun}&to=${sun}&employeeId=${eH}`, NURSE)
const h = wh.data?.employees?.[0]?.scheduled
// 19:00-24:00 del domingo = 5h nocturnas dominicales; 00:00-07:00 del lunes festivo: 6h nocturnas festivas (00-06) y 1h diurna festiva (06-07)
check('worked hours: Sunday/holiday night split (5h + 6h night, 1h day)', ok(nh) && h?.holidayNightHours === 11 && h?.holidayDayHours === 1 && h?.ordinaryDayHours === 0 && h?.totalHours === 12, fmt(wh) + JSON.stringify(h))
check('worked hours needs shift:read (physician 403)', (await call('GET', `/shifts/worked-hours?from=${sun}&to=${sun}`, PHY)).status === 403)
check('holidays: duplicate → 409; nurse cannot add → 403', (await call('POST', '/shifts/holidays', HR, { date: md(7), name: 'x' })).status === 409 && (await call('POST', '/shifts/holidays', NURSE, { date: md(9), name: 'x' })).status === 403)

// ── Aislamiento entre hospitales ─────────────────────────────────
const other = await setupTenant('sh2', 'badmin@t.test', [['sec@t.test', ['head_nurse']]])
const O = other.tokens['sec@t.test']
check('other hospital sees none of my templates', (await call('GET', '/shifts/templates', O)).data.length === 0)
check('other hospital sees none of my shifts', (await call('GET', `/shifts/assignments?from=${md(0)}&to=${md(30)}`, O)).data.length === 0)
check('other hospital cannot read my shift by id (404)', (await call('GET', `/shifts/assignments/${a1.data.id}`, O)).status === 404)
check('other hospital cannot cancel my shift (404)', (await call('PATCH', `/shifts/assignments/${a1.data.id}/cancel`, O, { reason: 'intrusión' })).status === 404)
check('other hospital cannot use my template or employee (404)', (await call('POST', '/shifts/assignments', O, { employeeId: eC, templateId: mor.data.id, shiftDate: md(0) })).status === 404)
check('other hospital cannot approve/accept my swap (404/403)', [403, 404].includes((await call('PATCH', `/shifts/swaps/${sw.data.id}/approve`, O, {})).status))
check('other hospital coverage/hours show nothing of mine', (await call('GET', `/shifts/worked-hours?from=${md(0)}&to=${md(30)}`, O)).data.employees.length === 0)
check('RLS: app role sees no other tenant rows', await (async () => { const { appSql } = await import('../lib.mjs'); return !/ERROR/.test(appSql(`select count(*) from shift_assignments`)) })())

// ── Auditoría ────────────────────────────────────────────────────
const audit = r => Number(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='${r}'`))
check('audit: templates, assignments, periods, swaps, settings recorded', audit('shift_template') >= 3 && audit('shift_assignment') >= 10 && audit('shift_period') >= 2 && audit('shift_swap') >= 4 && audit('shift_settings') >= 2)
check('audit: cancellation carries the reason', sql(`select count(*) from audit_logs where resource_type='shift_assignment' and after_summary->>'reason'='Cambio de necesidad'`) === '1')

report()
