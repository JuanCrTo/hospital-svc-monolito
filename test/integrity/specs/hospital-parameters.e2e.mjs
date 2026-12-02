// Parámetros del hospital: definiciones tipadas con validación en la BD, versiones inmutables con vigencia, resolución sede → hospital →
// defecto, parámetros sensibles con aprobación de una segunda persona (también simultánea), perfil institucional con NIT/REPS/zona IANA e
// historial inmutable, acceso por sede, aislamiento entre hospitales, permisos y auditoría.
import { appSql, call as call0, check, ctx as ctx2, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const call = async (...args) => { try { return await call0(...args) } catch { return await call0(...args) } }
const { T, F1, tokens } = await setupTenant('par', 'admin@t.test', [
  ['doc@t.test', ['hospital_configurator']], ['dir@t.test', ['parameter_approver']], ['contracts@t.test', ['parameter_approver']],
  ['sec@t.test', ['hr_manager']], ['local@t.test', ['nurse']]
])
let A = tokens.admin
const  W = tokens['doc@t.test'], AP1 = tokens['dir@t.test'], AP2 = tokens['contracts@t.test'], RD = tokens['sec@t.test'], NUR = tokens['local@t.test']
const ctx = `select set_config('app.tenant_id','${T.id}',false);`
const API = `http://127.0.0.1:${process.env.IT_API_PORT}/api/v1`
let n = 0
const def = (extra = {}, token = W) => call('POST', '/parameters/definitions', token, { code: `p.num_${++n}`, name: `Parámetro ${n}`, valueType: 'int', ...extra })
const val = (id, value, extra = {}, token = W) => call('PUT', `/parameters/definitions/${id}/value`, token, { value, reason: 'Ajuste de prueba', ...extra })
const eff = (code, token = W, q = '') => call('GET', `/parameters/effective?code=${code}${q}`, token)
const sleep = ms => new Promise(r => setTimeout(r, ms))

check('no business parameters are seeded', Number(sql(`${ctx} select count(*) from parameter_definitions where tenant_id='${T.id}'`).split('\n').pop()) === 0)

// ── Permisos ──
check('nurse cannot read (403)', (await call('GET', '/parameters/definitions', NUR)).status === 403)
check('reader (hr_manager) can read but not write', ok(await call('GET', '/parameters/definitions', RD)) && (await def({}, RD)).status === 403)
check('approver cannot define parameters (403)', (await def({}, AP1)).status === 403)
check('configurator cannot approve (403)', (await call('POST', `/parameters/change-requests/${'00000000-0000-4000-8000-000000000000'}/approve`, W, {})).status === 403)

// ── Definiciones ──
const d1 = await def({ minValue: 1, maxValue: 60, description: 'Minutos' })
check('int definition created, default NULL, active', ok(d1) && d1.data.defaultValue === null && d1.data.hasDefault === false && d1.data.isActive === true && d1.data.scope === 'hospital' && d1.data.minValue === 1, fmt(d1))
check('invalid code → 400', (await def({ code: 'Bad Code' })).status === 400 && (await def({ code: 'ab' })).status === 400)
check('duplicate code → 409', (await call('POST', '/parameters/definitions', W, { code: d1.data.code, name: 'x', valueType: 'bool' })).status === 409)
check('invalid type / scope → 400', (await def({ valueType: 'date' })).status === 400 && (await def({ scope: 'region' })).status === 400)
check('enum without options → 400; options on non-enum → 400', (await def({ valueType: 'enum' })).status === 400 && (await def({ options: ['a'] })).status === 400)
check('limits on a string → 400; min > max → 400; pattern on int → 400', (await def({ valueType: 'string', minValue: 1 })).status === 400 && (await def({ minValue: 10, maxValue: 5 })).status === 400 && (await def({ pattern: '^a$' })).status === 400)
check('invalid regex → 409 from the DB', (await def({ valueType: 'string', pattern: '([' })).status === 409)
check('default must satisfy the definition (DB) → 409', (await def({ minValue: 1, maxValue: 5, defaultValue: 9 })).status === 409)
check('unknown field → 400', (await def({ status: 'x' })).status === 400)
const dDef = await def({ valueType: 'int', minValue: 1, maxValue: 100, defaultValue: 15 })
check('technical default accepted', ok(dDef) && dDef.data.hasDefault && dDef.data.defaultValue === 15, fmt(dDef))
check('DB: code / type / scope immutable', /no se pueden modificar/.test(sqlErr(`${ctx} update parameter_definitions set code='otro.codigo' where id='${d1.data.id}'`)) && /no se pueden modificar/.test(sqlErr(`${ctx} update parameter_definitions set value_type='string', min_value=null, max_value=null where id='${d1.data.id}'`)))
check('DB: definitions cannot be deleted; app role cannot DELETE', /no se elimina/.test(sqlErr(`${ctx} delete from parameter_definitions where id='${d1.data.id}'`)) && /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from parameter_definitions where id='${d1.data.id}'`)))
check('DB: min/max on enum rejected by CHECK', /chk_parameter_definitions_limits/.test(sqlErr(`${ctx} insert into parameter_definitions (tenant_id,code,name,value_type,options,min_value) values ('${T.id}','x.enum','x','enum',jsonb_build_array('a'),1)`)))
const q1 = await call('GET', `/parameters/definitions?q=${d1.data.code.slice(2)}&valueType=int`, RD)
check('search with filters', ok(q1) && q1.data.items.some(i => i.id === d1.data.id), fmt(q1))
check('LIKE wildcards are literal', (await call('GET', '/parameters/definitions?q=%25', RD)).data.total === 0)
check('invalid filter → 400', (await call('GET', '/parameters/definitions?scope=zzz', RD)).status === 400)

// ── Valores y validaciones por tipo ──
const v1 = await val(d1.data.id, 15)
check('first value → version 1 with author and reason', ok(v1) && v1.data.version === 1 && v1.data.value === 15 && v1.data.changedBy === uid('doc@t.test') && v1.data.reason === 'Ajuste de prueba' && v1.data.approvedBy === null, fmt(v1))
check('second value → version 2', (await val(d1.data.id, 20)).data?.version === 2)
check('same value → 409', (await val(d1.data.id, 20)).status === 409)
check('above max / below min → 409 in Spanish', (await val(d1.data.id, 61)).status === 409 && /máximo/.test((await val(d1.data.id, 0)).message ?? '') === false && /mínimo/.test((await val(d1.data.id, 0)).message))
check('decimal into int → 409; string into int → 409; null → 400', (await val(d1.data.id, 1.5)).status === 409 && (await val(d1.data.id, '15')).status === 409 && (await val(d1.data.id, null)).status === 400)
check('missing / blank reason → 400', (await call('PUT', `/parameters/definitions/${d1.data.id}/value`, W, { value: 30 })).status === 400 && (await val(d1.data.id, 30, { reason: '   ' })).status === 400)
const dd = (await def({ valueType: 'decimal', minValue: 0, maxValue: 1 })).data
check('decimal accepted and range enforced', ok(await val(dd.id, 0.19)) && (await val(dd.id, 1.5)).status === 409)
const db = (await def({ valueType: 'bool' })).data
check('bool: true ok, "true" and 1 rejected', ok(await val(db.id, true)) && (await val(db.id, 'true')).status === 409 && (await val(db.id, 1)).status === 409)
const de = (await def({ valueType: 'enum', options: ['diario', 'semanal'] })).data
check('enum: option ok, other value rejected', ok(await val(de.id, 'diario')) && (await val(de.id, 'mensual')).status === 409)
const ds = (await def({ valueType: 'string', pattern: '^[A-Z]{3}-[0-9]{2}$' })).data
check('string: pattern enforced', ok(await val(ds.id, 'ABC-12')) && (await val(ds.id, 'abc')).status === 409 && /patrón/.test((await val(ds.id, 'abc')).message))
const dj = (await def({ valueType: 'json' })).data
check('json: object ok, scalar rejected', ok(await val(dj.id, { a: [1, 2] })) && (await val(dj.id, 5)).status === 409)
check('DB: invalid value rejected by SQL', /menor que el mínimo|máximo/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,version,value,reason,changed_by) values ('${T.id}','${d1.data.id}',0,'1000','x','${uid('doc@t.test')}')`)))
check('DB: values are immutable (update/delete)', /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update parameter_values set reason='x' where definition_id='${d1.data.id}'`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from parameter_values where definition_id='${d1.data.id}'`)))
check('app role cannot UPDATE / DELETE values', /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); update parameter_values set reason='x'`)) && /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from parameter_values`)))
check('definition limits frozen once values exist (409); name editable', (await call('PATCH', `/parameters/definitions/${d1.data.id}`, W, { maxValue: 10 })).status === 409 && ok(await call('PATCH', `/parameters/definitions/${d1.data.id}`, W, { name: 'Minutos de cita' })))
const hist = await call('GET', `/parameters/definitions/${d1.data.id}/values`, RD)
check('history lists every version, newest first', ok(hist) && hist.data.items.map(i => i.version).join() === '2,1' && hist.data.total === 2, fmt(hist))

// Concurrencia: 6 cambios simultáneos del mismo parámetro → versiones consecutivas y únicas
const dc = (await def({ minValue: 0, maxValue: 1000 })).data
const race = await Promise.all([101, 102, 103, 104, 105, 106].map(v => val(dc.id, v, { reason: `Carrera ${v}` })))
const vers = sql(`${ctx} select string_agg(version::text, ',' order by version) from parameter_values where definition_id='${dc.id}'`).split('\n').pop()
check('6 simultaneous changes → 6 consecutive versions, no duplicates', race.every(r => r.status === 200) && vers === '1,2,3,4,5,6', `${race.map(r => r.status)} ${vers}`)

// ── Alcance y resolución efectiva ──
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const ps = (await def({ scope: 'facility', minValue: 0, maxValue: 100 })).data
check('effective: nothing assigned and no default → source none, value null', (await eff(ps.code)).data?.source === 'none' && (await eff(ps.code)).data?.value === null)
check('effective: technical default when nothing assigned', (await eff(dDef.data.code)).data?.source === 'default' && (await eff(dDef.data.code)).data?.value === 15)
await val(ps.id, 10)
check('effective: hospital value', (await eff(ps.code)).data?.source === 'hospital' && (await eff(ps.code)).data?.value === 10)
await val(ps.id, 25, { facilityId: F1 })
const e1 = await eff(ps.code)
check('effective: sede value wins over hospital (token sede F1)', e1.data?.source === 'facility' && e1.data?.value === 25 && e1.data?.facilityId === F1, fmt(e1))
check('effective for another sede is forbidden (403)', (await eff(ps.code, W, `&facilityId=${F2}`)).status === 403)
check('writing a value for another sede is forbidden (403)', (await val(ps.id, 5, { facilityId: F2 })).status === 403)
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
const A2 = await ctx2('admin@t.test', T.id, F2)
A = await ctx2('admin@t.test', T.id, F1)
check('in sede F2 the hospital value applies (no override)', (await eff(ps.code, A2)).data?.source === 'hospital')
check('sede value in F2 does not alter F1', ok(await val(ps.id, 40, { facilityId: F2 }, A2)) && (await eff(ps.code)).data?.value === 25 && (await eff(ps.code, A2)).data?.value === 40)
check('sede history filtered by facility', (await call('GET', `/parameters/definitions/${ps.id}/values?facilityId=${F1}`, RD)).data.total === 1 && (await call('GET', `/parameters/definitions/${ps.id}/values?hospitalOnly=true`, RD)).data.total === 1)
check('hospital-scope parameter rejects a sede value (400 and DB)', (await val(d1.data.id, 33, { facilityId: F1 })).status === 400 && /alcance hospital/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,facility_id,version,value,reason,changed_by) values ('${T.id}','${d1.data.id}','${F1}',0,'33','x','${uid('doc@t.test')}')`)))
check('DB: sede of another hospital rejected', /no pertenece/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,facility_id,version,value,reason,changed_by) values ('${T.id}','${ps.id}','${sql(`select id from facilities where tenant_id<>'${T.id}' limit 1`) || '00000000-0000-4000-8000-000000000001'}',0,'7','x','${uid('doc@t.test')}')`)) || /foreign key|violates/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,facility_id,version,value,reason,changed_by) values ('${T.id}','${ps.id}','00000000-0000-4000-8000-000000000001',0,'7','x','${uid('doc@t.test')}')`)))
// Vigencia
const pt = (await def({})).data
await val(pt.id, 1)
const soon = new Date(Date.now() + 4000).toISOString()
const sch = await val(pt.id, 2, { effectiveFrom: soon })
check('future-dated value is accepted but not yet effective', ok(sch) && (await eff(pt.code)).data?.value === 1, fmt(sch))
check('scheduled flag in history', (await call('GET', `/parameters/definitions/${ps.id}/values?hospitalOnly=true`, RD)).data.items.length >= 1 && (await call('GET', `/parameters/definitions/${pt.id}/values`, RD)).data.items[0].isScheduled === true)
check('past effectiveFrom → 409; not after previous → 409', (await val(pt.id, 78, { effectiveFrom: new Date(Date.now() - 3600e3).toISOString() })).status === 409 && (await val(pt.id, 79, { effectiveFrom: new Date(Date.now() + 1000).toISOString() })).status === 409)
await sleep(4500)
check('after the effective date the scheduled value applies', (await eff(pt.code)).data?.value === 2 && (await eff(pt.code)).data?.version === 2)
const all = await call('GET', '/parameters/effective', W)
check('effective without code lists active parameters', ok(all) && all.data.items.length >= 5 && all.data.items.every(i => 'source' in i), fmt(all))
check('inactive parameter: no longer effective and rejects values', ok(await call('PATCH', `/parameters/definitions/${dd.id}`, W, { isActive: false })) && (await eff(dd.code)).status === 404 && (await val(dd.id, 0.5)).status === 409)
check('unknown code → 404', (await eff('no.existe')).status === 404)

// ── Parámetros sensibles: dos personas ──
const sx = (await def({ isSensitive: true, minValue: 0, maxValue: 100000000, defaultValue: 0 })).data
check('sensitive definition hides its default', sx.isSensitive === true && sx.defaultValue === null && sx.hasDefault === true)
check('direct set of a sensitive parameter → 409', (await val(sx.id, 500)).status === 409)
check('DB: sensitive value without approver rejected', /segunda persona/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,version,value,reason,changed_by) values ('${T.id}','${sx.id}',0,'500','x','${uid('doc@t.test')}')`)))
check('DB: approver equal to author rejected', /chk_parameter_values_approver|segunda persona/.test(sqlErr(`${ctx} insert into parameter_values (tenant_id,definition_id,version,value,reason,changed_by,approved_by) values ('${T.id}','${sx.id}',0,'500','x','${uid('doc@t.test')}','${uid('doc@t.test')}')`)))
check('request for a non-sensitive parameter → 409', (await call('POST', `/parameters/definitions/${d1.data.id}/change-requests`, W, { value: 30, reason: 'x' })).status === 409)
check('request needs parameter:write (approver → 403)', (await call('POST', `/parameters/definitions/${sx.id}/change-requests`, AP1, { value: 500, reason: 'x' })).status === 403)
check('request with out-of-range value → 409', (await call('POST', `/parameters/definitions/${sx.id}/change-requests`, W, { value: -5, reason: 'x' })).status === 409)
const r1 = await call('POST', `/parameters/definitions/${sx.id}/change-requests`, W, { value: 500000, reason: 'Tope de aprobación 2027' })
check('request created pending', ok(r1) && r1.data.status === 'pending' && r1.data.requestedBy === uid('doc@t.test') && r1.data.definitionCode === sx.code, fmt(r1))
check('second pending request for the same parameter → 409', (await call('POST', `/parameters/definitions/${sx.id}/change-requests`, W, { value: 600000, reason: 'otra' })).status === 409)
check('the value is not applied while pending', (await eff(sx.code)).data?.source === 'default')
check('pending list for approvers', (await call('GET', '/parameters/change-requests?status=pending', AP1)).data.items.some(i => i.id === r1.data.id))
check('requester (write only) cannot approve (403)', (await call('POST', `/parameters/change-requests/${r1.data.id}/approve`, W, {})).status === 403)
// admin tiene write+approve: su propia solicitud no la puede aprobar
const sy = (await def({ isSensitive: true })).data
const rA = await call('POST', `/parameters/definitions/${sy.id}/change-requests`, A, { value: 700000, reason: 'Propuesta del admin' })
check('admin proposes but cannot approve or reject own request (403)', rA.status === 201 && (await call('POST', `/parameters/change-requests/${rA.data.id}/approve`, A, {})).status === 403 && (await call('POST', `/parameters/change-requests/${rA.data.id}/reject`, A, { note: 'x' })).status === 403)
check('only the requester can cancel (others 403); cancel works', (await call('POST', `/parameters/change-requests/${rA.data.id}/cancel`, W)).status === 403 && (await call('POST', `/parameters/change-requests/${rA.data.id}/cancel`, A)).data?.status === 'cancelled')
check('cancelled request cannot be approved (409)', (await call('POST', `/parameters/change-requests/${r1.data.id}/reject`, AP1, {})).status === 400 && (await call('POST', `/parameters/change-requests/${rA.data.id}/approve`, AP1, {})).status === 409)
// carrera de dos aprobadores
const [x1, x2] = await Promise.all([AP1, AP2].map(t => call('POST', `/parameters/change-requests/${r1.data.id}/approve`, t, { note: 'Aprobado' })))
check('two simultaneous approvals → exactly one wins, the other 409', [x1.status, x2.status].sort().join() === '200,409', `${x1.status} ${x2.status}`)
const sv = await eff(sx.code)
check('approved value is effective, v1, with author = proposer and approver set', sv.data?.value === 500000 && sv.data?.source === 'hospital', fmt(sv))
const sh = await call('GET', `/parameters/definitions/${sx.id}/values`, RD)
check('history shows proposer, approver and the request', sh.data.items[0].changedBy === uid('doc@t.test') && [uid('dir@t.test'), uid('contracts@t.test')].includes(sh.data.items[0].approvedBy) && sh.data.items[0].changeRequestId === r1.data.id, fmt(sh))
check('approve is idempotent-safe: re-approving → 409', (await call('POST', `/parameters/change-requests/${r1.data.id}/approve`, AP1, {})).status === 409)
const r2 = await call('POST', `/parameters/definitions/${sx.id}/change-requests`, W, { value: 500000, reason: 'Mismo valor' })
check('approving a request equal to the current value fails atomically (409) and stays pending', (await call('POST', `/parameters/change-requests/${r2.data.id}/approve`, AP1, {})).status === 409 && (await call('GET', `/parameters/change-requests/${r2.data.id}`, AP1)).data.status === 'pending')
check('reject needs a note (400); reject works', (await call('POST', `/parameters/change-requests/${r2.data.id}/reject`, AP1, {})).status === 400 && (await call('POST', `/parameters/change-requests/${r2.data.id}/reject`, AP1, { note: 'Sin cambio' })).data?.status === 'rejected')
check('DB: resolved requests are immutable; decision by the requester impossible', /ya fue resuelta/.test(sqlErr(`${ctx} update parameter_change_requests set status='pending', decided_by=null, decided_at=null where id='${r2.data.id}'`)) && /chk_parameter_change_requests_decision/.test(sqlErr(`${ctx} insert into parameter_change_requests (tenant_id,definition_id,proposed_value,reason,status,requested_by,decided_by,decided_at) values ('${T.id}','${sy.id}','1','x','pending','${uid('doc@t.test')}','${uid('doc@t.test')}',now())`)) && /debe quedar pendiente/.test(sqlErr(`${ctx} insert into parameter_change_requests (tenant_id,definition_id,proposed_value,reason,status,requested_by,decided_by,decided_at) values ('${T.id}','${sy.id}','1','x','approved','${uid('doc@t.test')}','${uid('dir@t.test')}',now())`)))
check('DB: requests cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from parameter_change_requests where id='${r2.data.id}'`)))
check('DB: cannot propose a change for a non-sensitive parameter', /Solo los parámetros sensibles/.test(sqlErr(`${ctx} insert into parameter_change_requests (tenant_id,definition_id,proposed_value,reason,requested_by) values ('${T.id}','${d1.data.id}','1','x','${uid('doc@t.test')}')`)))
check('DB: sensitivity and limits frozen once values exist', /Con valores ya asignados/.test(sqlErr(`${ctx} update parameter_definitions set is_sensitive=false where id='${sx.id}'`)))
const sensReads = Number(sql(`select count(*) from audit_logs where resource_type='parameter_sensitive' and tenant_id='${T.id}'`))
check('reads of sensitive values are audited (effective + history)', sensReads >= 3, String(sensReads))

// ── Perfil institucional ──
const W9 = n => String(900100000 + n)
const dv = nit => { const w = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]; const s = [...nit].reverse().reduce((a, d, i) => a + Number(d) * w[i], 0) % 11; return String(s > 1 ? 11 - s : s) }
const nitA = W9(11)
const prof = { legalName: 'Hospital Universitario SAS', nit: `${nitA}-${dv(nitA)}`, repsCode: '110010000101', legalRepresentative: 'Ana Gómez', address: 'Cra 7 # 10-20', phone: '+57 601 5550000', timezone: 'America/Bogota', email: 'GERENCIA@hospital.co' }
check('profile not registered → 404', (await call('GET', '/parameters/profile', RD)).status === 404)
check('profile write needs parameter:write (reader 403)', (await call('PUT', '/parameters/profile', RD, prof)).status === 403)
const wrongDv = String((Number(dv(nitA)) + 1) % 10)
check('wrong NIT check digit → 400', (await call('PUT', '/parameters/profile', W, { ...prof, nit: `${nitA}-${wrongDv}` })).status === 400)
check('missing NIT check digit → 400', (await call('PUT', '/parameters/profile', W, { ...prof, nit: nitA })).status === 400)
check('invalid REPS → 400', (await call('PUT', '/parameters/profile', W, { ...prof, repsCode: '123' })).status === 400)
check('invalid time zones → 400 (Mars/Base, EST, free text)', (await Promise.all(['Mars/Base', 'EST', 'Bogota', ''].map(timezone => call('PUT', '/parameters/profile', W, { ...prof, timezone })))).every(r => r.status === 400))
check('invalid phone / email → 400', (await call('PUT', '/parameters/profile', W, { ...prof, phone: 'abc' })).status === 400 && (await call('PUT', '/parameters/profile', W, { ...prof, email: 'x' })).status === 400)
const p1 = await call('PUT', '/parameters/profile', W, prof)
check('profile created (version 1, email normalized, NIT with DV)', ok(p1) && p1.data.version === 1 && p1.data.email === 'gerencia@hospital.co' && p1.data.nitFull === prof.nit && p1.data.timezone === 'America/Bogota', fmt(p1))
check('profile readable by reader', (await call('GET', '/parameters/profile', RD)).data?.legalName === prof.legalName)
check('update without reason → 400; identical profile → 409', (await call('PUT', '/parameters/profile', W, prof)).status === 400 && (await call('PUT', '/parameters/profile', W, { ...prof, reason: 'igual' })).status === 409)
const p2 = await call('PUT', '/parameters/profile', W, { ...prof, address: 'Av. 68 # 5-50', timezone: 'America/Lima', reason: 'Traslado de sede principal' })
check('profile updated → version 2 with new data', ok(p2) && p2.data.version === 2 && p2.data.address === 'Av. 68 # 5-50' && p2.data.timezone === 'America/Lima', fmt(p2))
const ph = await call('GET', '/parameters/profile/history', RD)
check('profile history keeps both versions with reason and author', ok(ph) && ph.data.length === 2 && ph.data[1].reason === 'Registro inicial del perfil institucional' && ph.data[0].reason === 'Traslado de sede principal' && ph.data[1].address === 'Cra 7 # 10-20' && ph.data[0].changedBy === uid('doc@t.test'), fmt(ph))
check('DB: profile history immutable', /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update hospital_profile_history set reason='x' where tenant_id='${T.id}'`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from hospital_profile_history`)) && /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); update hospital_profile_history set reason='x'`)))
check('DB: profile cannot be deleted; reason must change; time zone validated', /no se elimina/.test(sqlErr(`${ctx} delete from hospital_profile where tenant_id='${T.id}'`)) && /motivo nuevo/.test(sqlErr(`${ctx} update hospital_profile set address='z' where tenant_id='${T.id}'`)) && /Zona horaria/.test(sqlErr(`${ctx} update hospital_profile set timezone='Mars/Base', change_reason='z' where tenant_id='${T.id}'`)))
check('DB: NIT check digit and REPS validated', /chk_hospital_profile_nit_dv/.test(sqlErr(`${ctx} update hospital_profile set nit_dv='${wrongDv}', change_reason='y' where tenant_id='${T.id}'`)) && /chk_hospital_profile_reps/.test(sqlErr(`${ctx} update hospital_profile set reps_code='12', change_reason='y2' where tenant_id='${T.id}'`)))
const [pc1, pc2] = await Promise.all([1, 2].map(i => call('PUT', '/parameters/profile', W, { ...prof, address: `Concurrente ${i}`, timezone: 'America/Lima', reason: `Carrera ${i}` })))
check('simultaneous profile updates both apply in sequence (versions 3 and 4)', pc1.status === 200 && pc2.status === 200 && sql(`${ctx} select string_agg(version::text, ',' order by version) from hospital_profile_history where tenant_id='${T.id}'`).split('\n').pop() === '1,2,3,4')

// ── Aislamiento entre hospitales ──
const { tokens: other } = await setupTenant('par2', 'badmin@t.test', [])
const OB = other.admin
check('other hospital sees none of our parameters or requests', (await call('GET', '/parameters/definitions', OB)).data.total === 0 && (await call('GET', '/parameters/change-requests', OB)).data.total === 0)
check('other hospital: detail / value / history / request / approve → 404', (await Promise.all([
  call('GET', `/parameters/definitions/${d1.data.id}`, OB), val(d1.data.id, 5, {}, OB), call('GET', `/parameters/definitions/${d1.data.id}/values`, OB),
  call('POST', `/parameters/definitions/${sx.id}/change-requests`, OB, { value: 1, reason: 'x' }), call('POST', `/parameters/change-requests/${r2.data.id}/approve`, OB, {})
])).every(r => r.status === 404))
check('other hospital has no profile and can use the same codes', (await call('GET', '/parameters/profile', OB)).status === 404 && ok(await call('POST', '/parameters/definitions', OB, { code: d1.data.code, name: 'Propio', valueType: 'int' })))
check('other hospital cannot reuse our NIT (409)', (await call('PUT', '/parameters/profile', OB, { ...prof, legalName: 'Otro', timezone: 'America/Bogota' })).status === 409)
check('RLS: app role without tenant context sees nothing', ['parameter_definitions', 'parameter_values', 'parameter_change_requests', 'hospital_profile', 'hospital_profile_history'].every(t => appSql(`select 1/(count(*)) from ${t}`).includes('division by zero')))

// ── Auditoría ──
const acts = sql(`select string_agg(distinct resource_type || ':' || action, ',' order by resource_type || ':' || action) from audit_logs where tenant_id='${T.id}' and resource_type like 'parameter%' or (tenant_id='${T.id}' and resource_type='hospital_profile')`).split('\n').pop()
check('definitions, values, requests, decisions and profile are audited', ['hospital_profile:CREATE', 'hospital_profile:UPDATE', 'parameter_change_request:CREATE', 'parameter_change_request:STATE_CHANGE', 'parameter_definition:CREATE', 'parameter_definition:UPDATE', 'parameter_value:UPDATE', 'parameter_sensitive:READ'].every(a => acts.includes(a)), acts)
check('approval audit records the decision', Number(sql(`select count(*) from audit_logs where resource_type='parameter_change_request' and action='STATE_CHANGE' and after_summary->>'status'='approved' and tenant_id='${T.id}'`)) === 1)
check('a failed change leaves no audit trace (atomic)', Number(sql(`select count(*) from audit_logs where resource_type='parameter_value' and tenant_id='${T.id}'`)) === Number(sql(`${ctx} select count(*) from parameter_values where tenant_id='${T.id}' and change_request_id is null`).split('\n').pop()))

report()
