// Indicadores de gestión: definiciones sobre fuentes cerradas, metas con vigencia (historial inmutable), valores por periodo
// calculados de forma idempotente (también bajo concurrencia), semáforo resuelto por la BD, alertas en rojo, serie y tendencia,
// dinero solo con report:financial, fuentes opcionales ausentes, RLS entre hospitales, permisos, auditoría y CSV.
import { randomUUID as U } from 'node:crypto'
import { BASE, appSql, call as rawCall, check, fmt, newPatient, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

// Reintento ante un socket keep-alive cerrado por el servidor (solo ocurre antes de enviar la petición).
const call = async (...a) => { try { return await rawCall(...a) } catch { return rawCall(...a) } }

const { T, F1, tokens } = await setupTenant('ind', 'admin@t.test', [
  ['cartera@t.test', ['executive_manager']], ['auditor@t.test', ['quality_auditor']], ['doc@t.test', ['medical_director']],
  ['dir@t.test', ['physician']], ['billing@t.test', ['quality_auditor', 'payroll_approver']]
])
const A = tokens.admin, EXEC = tokens['cartera@t.test'], AUD = tokens['auditor@t.test'], MD = tokens['doc@t.test'], PHYS = tokens['dir@t.test'], FIN = tokens['billing@t.test']
const ADMIN = uid('admin@t.test')
const O = await setupTenant('indb', 'badmin@t.test', [])
const P1 = await newPatient(A)
const get = (p, t) => call('GET', `/indicators/${p}`, t)
const post = (p, t, b) => call('POST', `/indicators/${p}`, t, b)
const ok = (name, r) => check(name, r === 'OK', r)
const bad = (name, r, re) => check(name, r !== 'OK' && re.test(r), r.slice(0, 200))
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id

// ── Siembra de citas (no-show) y cartera ──
const apt = (st, day, h) => `insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by${st === 'cancelled' ? ', canceled_at, cancellation_reason' : ''}) values ('${T.id}','${F1}','${P1}','${ADMIN}','${day}T${h}:00:00Z','${day}T${h}:30:00Z','${st}','${ADMIN}'${st === 'cancelled' ? ", now(), 'Prueba'" : ''})`
const aug = [['completed', '05', '15'], ['completed', '06', '15'], ['no_show', '07', '15'], ['no_show', '08', '15']]
const sep = [['completed', '05', '15'], ['completed', '06', '15'], ['completed', '07', '15'], ['no_show', '08', '15']]
const oct = [['completed', '02', '15'], ['completed', '03', '15'], ['completed', '04', '15'], ['completed', '05', '15'], ['no_show', '06', '15'], ['cancelled', '07', '15']]
const inv = (id, num, bal, issued, due) => `insert into invoices (id, tenant_id, facility_id, patient_id, number, status, subtotal, discount_total, tax_total, total, amount_paid, balance, issued_at, due_date, created_by) values ('${id}','${T.id}','${F1}','${P1}','${num}','issued',${bal},0,0,${bal},0,${bal},'${issued}','${due}','${ADMIN}')`
ok('seed: appointments and receivables', sqlErr(`select set_config('app.tenant_id','${T.id}',false); set session_replication_role = replica;
  ${[...aug.map(([s, d, h]) => apt(s, `2026-08-${d}`, h)), ...sep.map(([s, d, h]) => apt(s, `2026-09-${d}`, h)), ...oct.map(([s, d, h]) => apt(s, `2026-10-${d}`, h))].join(';\n')};
  ${inv(U(), 'IND-1', 300000, '2026-10-10T15:00:00Z', '2026-09-20')};
  ${inv(U(), 'IND-2', 700000, '2026-10-11T15:00:00Z', '2026-12-01')}`))

// ── Fuentes registradas ──
const src = await get('sources', MD)
check('sources: 7 registered, all available', src.status === 200 && src.data.length === 7 && src.data.every(s => s.available), fmt(src))
check('sources: financial flag only on receivables', src.data.filter(s => s.financial).map(s => s.code).join() === 'overdue_receivables_pct')

// ── Permisos ──
check('physician cannot read indicators', (await get('definitions', PHYS)).status === 403)
check('physician cannot see sources', (await get('sources', PHYS)).status === 403)
const body = { code: 'NO_SHOW', name: 'Inasistencia a citas', source: 'appointment_no_show_rate', goodDirection: 'lower' }
check('medical director (read only) cannot create a definition', (await post('definitions', MD, body)).status === 403)
check('quality auditor (read + run) cannot create a definition', (await post('definitions', AUD, body)).status === 403)

// ── Definiciones ──
const d1 = await post('definitions', EXEC, body)
check('definition created (executive: read + write)', d1.status === 201 && d1.data.unit === 'percent' && d1.data.isFinancial === false && d1.data.active === true, fmt(d1))
const NS = d1.data.id
check('duplicate code → 409 in Spanish', (await post('definitions', EXEC, body)).status === 409)
for (const [name, b] of [
  ['lowercase code', { ...body, code: 'no show' }],
  ['unknown source', { ...body, code: 'X1', source: 'ganancias_secretas' }],
  ['bad direction', { ...body, code: 'X2', goodDirection: 'up' }],
  ['bad unit', { ...body, code: 'X3', unit: 'dollars' }],
  ['unknown field (forbidNonWhitelisted)', { ...body, code: 'X4', tenantId: T.id }],
  ['blank name', { ...body, code: 'X5', name: '   ' }]
]) {
  const r = await post('definitions', EXEC, b)
  check(`definition rejected: ${name}`, r.status === 400, fmt(r))
}
const bed = (await post('definitions', EXEC, { code: 'BED_OCC', name: 'Ocupación de camas', source: 'bed_occupancy', goodDirection: 'higher' })).data
const recv = (await post('definitions', EXEC, { code: 'RECV_OVERDUE', name: '=SUMA(1) Cartera vencida', source: 'overdue_receivables_pct', goodDirection: 'lower' })).data
check('financial source flags the definition as financial', recv?.isFinancial === true, JSON.stringify(recv))
const maint = (await post('definitions', EXEC, { code: 'PM_COMPLIANCE', name: 'Cumplimiento preventivo', source: 'preventive_maintenance_compliance_pct', goodDirection: 'higher' })).data
const purch = (await post('definitions', EXEC, { code: 'PO_DELIVERY', name: 'Cumplimiento de entregas', source: 'purchase_delivery_compliance_pct', goodDirection: 'higher' })).data
const cover = (await post('definitions', EXEC, { code: 'SHIFT_COVER', name: 'Cobertura de turnos', source: 'shift_coverage_pct', goodDirection: 'higher' })).data
const lab = (await post('definitions', EXEC, { code: 'LAB_TAT', name: 'TAT laboratorio', source: 'lab_tat_hours', goodDirection: 'lower' })).data
check('list definitions', (await get('definitions', MD)).data.length === 7)
check('filter by source', (await get('definitions?source=bed_occupancy', MD)).data.length === 1)
const patch = await call('PATCH', `/indicators/definitions/${NS}`, EXEC, { name: 'Inasistencia (no-show)', description: 'Citas no asistidas' })
check('definition renamed', patch.status === 200 && patch.data.name === 'Inasistencia (no-show)', fmt(patch))
check('PATCH cannot change the source (DTO whitelist)', (await call('PATCH', `/indicators/definitions/${NS}`, EXEC, { source: 'bed_occupancy' })).status === 400)
check('PATCH empty body → 400', (await call('PATCH', `/indicators/definitions/${NS}`, EXEC, {})).status === 400)
check('definition not found → 404', (await get(`definitions/${U()}`, MD)).status === 404)
bad('SQL: definition code is immutable', sqlErr(`update indicator_definitions set code='OTHER' where id='${NS}'`), /no se pueden cambiar/)
bad('SQL: definition source is immutable', sqlErr(`update indicator_definitions set source='bed_occupancy' where id='${NS}'`), /no se pueden cambiar/)
bad('SQL: definition direction is immutable', sqlErr(`update indicator_definitions set good_direction='higher' where id='${NS}'`), /no se pueden cambiar/)
bad('SQL: definition cannot be deleted', sqlErr(`delete from indicator_definitions where id='${NS}'`), /no se eliminan/)
bad('SQL: source outside the closed set is rejected', sqlErr(`insert into indicator_definitions (tenant_id, code, name, source, unit, good_direction, is_financial) values ('${T.id}','ZZ','z','nope','percent','higher',false)`), /chk_indicator_definitions_source/)
bad('SQL: financial flag must match the source', sqlErr(`insert into indicator_definitions (tenant_id, code, name, source, unit, good_direction, is_financial) values ('${T.id}','ZZ','z','overdue_receivables_pct','percent','lower',false)`), /chk_indicator_definitions_financial/)
bad('SQL: bad code pattern rejected', sqlErr(`insert into indicator_definitions (tenant_id, code, name, source, unit, good_direction, is_financial) values ('${T.id}','a b','z','bed_occupancy','percent','higher',false)`), /chk_indicator_definitions_code/)
bad('hospital_app cannot delete definitions', appSql(`delete from indicator_definitions`), /permission denied|row-level|no se eliminan/)

// ── Semáforo: función pura de la BD ──
const st = (d, v, g, y) => sql(`select indicator_status('${d}', ${v}, ${g}, ${y})`)
const grid = [['higher', 90, 80, 60, 'green'], ['higher', 80, 80, 60, 'green'], ['higher', 70, 80, 60, 'yellow'], ['higher', 60, 80, 60, 'yellow'], ['higher', 59.99, 80, 60, 'red'],
  ['lower', 10, 20, 30, 'green'], ['lower', 20, 20, 30, 'green'], ['lower', 25, 20, 30, 'yellow'], ['lower', 30, 20, 30, 'yellow'], ['lower', 30.01, 20, 30, 'red'], ['higher', 0, 80, 60, 'red']]
check('indicator_status grid (boundaries, both directions)', grid.every(([d, v, g, y, e]) => st(d, v, g, y) === e), grid.map(([d, v, g, y]) => st(d, v, g, y)).join())
check('indicator_status: null value → no_data; null thresholds → no_target', sql(`select indicator_status('higher', null, 1, 1)`) === 'no_data' && sql(`select indicator_status('higher', 5, null, null)`) === 'no_target')

// ── Metas ──
const tgt = b => post('targets', EXEC, b)
check('quality auditor cannot create targets', (await post('targets', AUD, { definitionId: NS, validFrom: '2026-01-01', greenThreshold: 15, yellowThreshold: 30 })).status === 403)
check('lower-is-better: green above yellow → 409', (await tgt({ definitionId: NS, validFrom: '2026-01-01', greenThreshold: 40, yellowThreshold: 30 })).status === 409)
check('higher-is-better: green below yellow → 409', (await tgt({ definitionId: bed.id, validFrom: '2026-01-01', greenThreshold: 50, yellowThreshold: 60 })).status === 409)
bad('SQL: threshold order enforced by trigger', sqlErr(`insert into indicator_targets (tenant_id, definition_id, valid_from, green_threshold, yellow_threshold) values ('${T.id}','${NS}','2026-01-01',40,30)`), /umbral verde/)
check('bad date → 400', (await tgt({ definitionId: NS, validFrom: '2026-13-45', greenThreshold: 15, yellowThreshold: 30 })).status === 400)
check('non numeric threshold → 400', (await tgt({ definitionId: NS, validFrom: '2026-01-01', greenThreshold: 'x', yellowThreshold: 30 })).status === 400)
check('unknown definition → 404', (await tgt({ definitionId: U(), validFrom: '2026-01-01', greenThreshold: 15, yellowThreshold: 30 })).status === 404)
const t1 = await tgt({ definitionId: NS, validFrom: '2026-01-01', greenThreshold: 15, yellowThreshold: 30, targetValue: 10, notes: 'Meta anual' })
check('hospital-wide target created', t1.status === 201 && t1.data.facilityId === null && t1.data.greenThreshold === 15, fmt(t1))
check('same scope + validFrom → 409', (await tgt({ definitionId: NS, validFrom: '2026-01-01', greenThreshold: 10, yellowThreshold: 20 })).status === 409)
check('target for another hospital facility → 4xx', (await tgt({ definitionId: NS, facilityId: O.F1, validFrom: '2026-01-01', greenThreshold: 10, yellowThreshold: 20 })).status >= 400)
check('target history lists it', (await get(`targets?definitionId=${NS}`, MD)).data.length === 1)
const eff = await get(`targets/effective?definitionId=${NS}&date=2026-10-31`, MD)
check('effective target (hospital)', eff.status === 200 && eff.data.id === t1.data.id, fmt(eff))
check('no effective target before validFrom → 404', (await get(`targets/effective?definitionId=${NS}&date=2025-12-31`, MD)).status === 404)
bad('SQL: target cannot be updated', sqlErr(`update indicator_targets set green_threshold=1 where id='${t1.data.id}'`), /inmutable/)
bad('SQL: target cannot be deleted', sqlErr(`delete from indicator_targets where id='${t1.data.id}'`), /inmutable/)
bad('SQL: targets cannot be truncated', sqlErr(`truncate indicator_targets`), /inmutable|foreign key/)
bad('hospital_app cannot update targets', appSql(`update indicator_targets set green_threshold=1`), /permission denied|inmutable/)

// ── Cálculo de periodos ──
const run = (t, b) => post('snapshots/run', t, b)
const P = (s, e, x = {}) => ({ periodStart: s, periodEnd: e, ...x })
check('executive (write) cannot run', (await run(EXEC, P('2026-08-01', '2026-08-31'))).status === 403)
check('physician cannot run', (await run(PHYS, P('2026-08-01', '2026-08-31'))).status === 403)
check('end before start → 400', (await run(AUD, P('2026-08-31', '2026-08-01'))).status === 400)
check('period longer than a year → 400', (await run(AUD, P('2025-01-01', '2026-08-01'))).status === 400)
check('invalid calendar date → 400', (await run(AUD, P('2026-02-30', '2026-03-01'))).status === 400)
check('foreign facility → 403', (await run(AUD, P('2026-08-01', '2026-08-31', { facilityId: O.F1 }))).status === 403)
check('unknown definition id → 404', (await run(AUD, P('2026-08-01', '2026-08-31', { definitionIds: [U()] }))).status === 404)
check('extra field rejected', (await run(AUD, { ...P('2026-08-01', '2026-08-31'), tenantId: T.id })).status === 400)

const r1 = await run(AUD, P('2026-08-01', '2026-08-31', { definitionIds: [NS] }))
const s1 = r1.data?.created?.[0]
check('run Aug: no-show 2/4 = 50 and RED against lower-is-better 15/30', r1.status === 200 && r1.data.created.length === 1 && s1.value === 50 && s1.numerator === 2 && s1.denominator === 4 && s1.status === 'red' && s1.targetId === t1.data.id && s1.greenThreshold === 15 && s1.yellowThreshold === 30, fmt(r1) + JSON.stringify(r1.data))
const r1b = await run(AUD, P('2026-08-01', '2026-08-31', { definitionIds: [NS] }))
check('rerun is idempotent (nothing recalculated)', r1b.status === 200 && r1b.data.created.length === 0 && r1b.data.existing.length === 1 && r1b.data.existing[0].id === s1.id)
check('exactly one snapshot row in the DB', sql(`select count(*) from indicator_snapshots where definition_id='${NS}'`) === '1')
const al = await get('alerts', MD)
check('alerts list the red indicator', al.status === 200 && al.data.count === 1 && al.data.alerts[0].code === 'NO_SHOW' && al.data.alerts[0].status === 'red', fmt(al) + JSON.stringify(al.data))
const r2 = await run(AUD, P('2026-09-01', '2026-09-30', { definitionIds: [NS] }))
check('run Sep: 1/4 = 25 → yellow', r2.data?.created?.[0]?.value === 25 && r2.data.created[0].status === 'yellow', JSON.stringify(r2.data))
const r3 = await run(AUD, P('2026-10-01', '2026-10-31', { definitionIds: [NS] }))
check('run Oct: cancelled excluded, 1/5 = 20 → yellow', r3.data?.created?.[0]?.value === 20 && r3.data.created[0].denominator === 5 && r3.data.created[0].status === 'yellow', JSON.stringify(r3.data))
const al2 = await get('alerts', MD)
check('alerts use the LATEST value: no longer red', al2.status === 200 && al2.data.count === 0, JSON.stringify(al2.data))

// Serie y tendencia
const ser = await get(`definitions/${NS}/series`, MD)
check('series ordered oldest → newest', ser.status === 200 && ser.data.points.map(p => p.value).join() === '50,25,20', JSON.stringify(ser.data?.points?.map(p => p.value)))
check('trend improving (lower is better and values fall)', ser.data.trend.trend === 'improving' && ser.data.trend.slope < 0 && ser.data.trend.delta === -30 && ser.data.trend.points === 3 && ser.data.latestStatus === 'yellow', JSON.stringify(ser.data.trend))
check('series date filter', (await get(`definitions/${NS}/series?from=2026-09-01`, MD)).data.points.length === 2)
check('series for unknown definition → 404', (await get(`definitions/${U()}/series`, MD)).status === 404)

// Todas las fuentes en una pasada + valores reales
const rAll = await run(AUD, P('2026-10-01', '2026-10-31'))
const byCode = {}
for (const s of [...rAll.data.created, ...rAll.data.existing]) byCode[s.code ?? s.definitionId] = s
const codeOf = id => [NS, bed.id, recv.id, maint.id, purch.id, cover.id, lab.id].indexOf(id)
check('run all: Oct no-show already existed; others created', rAll.status === 200 && rAll.data.existing.length === 1 && rAll.data.created.length === 5, fmt(rAll) + JSON.stringify(rAll.data.skipped))
const sn = id => [...rAll.data.created, ...rAll.data.existing].find(s => s.definitionId === id)
check('bed occupancy: 0 bed-days over 0 beds → no data', sn(bed.id)?.value === null && sn(bed.id).status === 'no_data', JSON.stringify(sn(bed.id)))
check('sources without data: maintenance, purchasing, shifts, lab → no_data', [maint, purch, cover, lab].every(d => sn(d.id)?.value === null && sn(d.id).status === 'no_data'))
check('financial indicator skipped for a user without report:financial', rAll.data.skipped.length === 1 && rAll.data.skipped[0].code === 'RECV_OVERDUE' && /report:financial/.test(rAll.data.skipped[0].reason), JSON.stringify(rAll.data.skipped))
check('missing target → statuses no_target/no_data only', sql(`select count(*) from indicator_snapshots where definition_id='${bed.id}' and status='no_data'`) === '1')

// Dinero
const rf = await run(FIN, P('2026-10-01', '2026-10-31', { definitionIds: [recv.id] }))
const f1 = rf.data?.created?.[0]
check('financial run (run + report:financial): 300000/1000000 = 30%', rf.status === 200 && f1?.value === 30 && f1.numerator === 300000 && f1.denominator === 1000000 && f1.status === 'no_target', fmt(rf) + JSON.stringify(rf.data))
check('financial snapshot hidden from a user without report:financial (list)', (await get('snapshots?definitionId=' + recv.id, AUD)).data.total === 0)
check('financial snapshot visible with report:financial', (await get('snapshots?definitionId=' + recv.id, FIN)).data.total === 1)
check('financial series → 403 without report:financial', (await get(`definitions/${recv.id}/series`, AUD)).status === 403)
check('financial series visible with report:financial', (await get(`definitions/${recv.id}/series`, FIN)).status === 200)
const csvOf = async (t, qs = '') => { const r = await fetch(`${BASE}/indicators/snapshots/export${qs}`, { headers: { authorization: `Bearer ${t}` } }); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() } }
const csvAud = await csvOf(AUD)
check('CSV export without financial rows', csvAud.status === 200 && /text\/csv/.test(csvAud.type) && !csvAud.text.includes('RECV_OVERDUE') && csvAud.text.includes('NO_SHOW'), csvAud.text.slice(0, 200))
const csvFin = await csvOf(FIN)
check('CSV export neutralizes formula injection', csvFin.status === 200 && csvFin.text.includes("'=SUMA(1) Cartera vencida"), csvFin.text.slice(0, 400))

// Concurrencia: 6 ejecuciones simultáneas del mismo periodo
const racing = await Promise.all(Array.from({ length: 6 }, () => run(AUD, P('2026-07-01', '2026-07-31', { definitionIds: [NS, bed.id] }))))
check('concurrent runs all succeed', racing.every(r => r.status === 200), racing.map(r => r.status).join())
check('concurrent runs created exactly 2 snapshots in total', racing.reduce((n, r) => n + r.data.created.length, 0) === 2, racing.map(r => r.data?.created?.length).join())
check('concurrent runs: one row per definition', sql(`select count(*) from indicator_snapshots where period_start='2026-07-01'`) === '2')

// Meta por sede tiene prioridad y la BD la resuelve al insertar
const t2 = await tgt({ definitionId: NS, facilityId: F1, validFrom: '2026-10-01', greenThreshold: 25, yellowThreshold: 40 })
check('facility target created', t2.status === 201 && t2.data.facilityId === F1, fmt(t2))
const eff2 = await get(`targets/effective?definitionId=${NS}&date=2026-10-31`, MD)
check('effective target: facility beats hospital', eff2.data?.id === t2.data.id)
check('effective target before the facility target starts: hospital', (await get(`targets/effective?definitionId=${NS}&date=2026-09-30`, MD)).data?.id === t1.data.id)
check('facility target needs write permission on that facility', (await post('targets', AUD, { definitionId: NS, facilityId: F1, validFrom: '2026-11-01', greenThreshold: 1, yellowThreshold: 2 })).status === 403)
const r4 = await run(AUD, P('2026-10-01', '2026-10-15', { definitionIds: [NS] }))
check('new period picks the facility target (25/40) and GREEN/yellow is resolved by the DB', r4.data?.created?.[0]?.targetId === t2.data.id && r4.data.created[0].greenThreshold === 25 && r4.data.created[0].yellowThreshold === 40, JSON.stringify(r4.data))
check('the old snapshot keeps the target it was computed with', sql(`select target_id from indicator_snapshots where id='${s1.id}'`) === t1.data.id)
check('history keeps both targets', (await get(`targets?definitionId=${NS}`, MD)).data.length === 2 && (await get(`targets?definitionId=${NS}&facilityId=hospital`, MD)).data.length === 1)

// BD: estado y metas no se pueden falsear, snapshots inmutables
sql(`insert into indicator_snapshots (tenant_id, definition_id, facility_id, period_start, period_end, value, good_direction, status, target_id, green_threshold, yellow_threshold) values ('${T.id}','${NS}','${F1}','2026-01-01','2026-01-05',99,'higher','green','${t2.data.id}',1,0)`)
check('SQL: forged status/thresholds/direction are overwritten by the trigger (red, 25/40 resolved... lower)', sql(`select status||'|'||good_direction||'|'||green_threshold from indicator_snapshots where period_start='2026-01-01' and definition_id='${NS}'`) === 'red|lower|15.0000', sql(`select status||'|'||good_direction||'|'||green_threshold from indicator_snapshots where period_start='2026-01-01' and definition_id='${NS}'`))
bad('SQL: snapshot cannot be updated', sqlErr(`update indicator_snapshots set value=1 where id='${s1.id}'`), /inmutable/)
bad('SQL: snapshot cannot be deleted', sqlErr(`delete from indicator_snapshots where id='${s1.id}'`), /inmutable/)
bad('SQL: snapshots cannot be truncated', sqlErr(`truncate indicator_snapshots`), /inmutable/)
bad('SQL: duplicate period rejected', sqlErr(`insert into indicator_snapshots (tenant_id, definition_id, facility_id, period_start, period_end, value, good_direction, status) values ('${T.id}','${NS}','${F1}','2026-08-01','2026-08-31',1,'lower','green')`), /uq_indicator_snapshots_period/)
bad('SQL: period_end before period_start rejected', sqlErr(`insert into indicator_snapshots (tenant_id, definition_id, facility_id, period_start, period_end, value, good_direction, status) values ('${T.id}','${NS}','${F1}','2026-08-10','2026-08-01',1,'lower','green')`), /chk_indicator_snapshots_period/)
bad('SQL: facility of another hospital rejected', sqlErr(`insert into indicator_snapshots (tenant_id, definition_id, facility_id, period_start, period_end, value, good_direction, status) values ('${T.id}','${NS}','${O.F1}','2026-08-01','2026-08-31',1,'lower','green')`), /sede no pertenece/)
bad('hospital_app cannot update snapshots', appSql(`update indicator_snapshots set value=1`), /permission denied|inmutable/)
check('no HTTP route mutates snapshots', (await call('DELETE', `/indicators/snapshots/${s1.id}`, A)).status === 404 && (await call('PATCH', `/indicators/snapshots/${s1.id}`, A, { value: 1 })).status === 404)

// Listado paginado y filtros
const l1 = await get('snapshots?pageSize=2&page=1', MD)
check('snapshots paginated', l1.status === 200 && l1.data.data.length === 2 && l1.data.total >= 7 && l1.data.pageSize === 2, fmt(l1))
check('filter by status red', (await get('snapshots?status=red', MD)).data.data.every(s => s.status === 'red'))
check('filter by status invalid → 400', (await get('snapshots?status=purple', MD)).status === 400)
check('filter by period', (await get(`snapshots?definitionId=${NS}&from=2026-09-01&to=2026-09-30`, MD)).data.total === 1)
check('page size over the cap → 400', (await get('snapshots?pageSize=5000', MD)).status === 400)
check('all facilities accepted for a tenant-wide reader', (await get('snapshots?facilityId=all', MD)).status === 200)
check('foreign facility on read → 403', (await get(`snapshots?facilityId=${O.F1}`, MD)).status === 403)

// Fuentes opcionales ausentes
sql(`alter table purchase_receipts rename to purchase_receipts_hidden`)
const rMiss = await run(AUD, P('2026-06-01', '2026-06-30', { definitionIds: [purch.id, NS] }))
sql(`alter table purchase_receipts_hidden rename to purchase_receipts`)
check('missing optional table (to_regclass) → source skipped, run does not break', rMiss.status === 200 && rMiss.data.skipped.length === 1 && rMiss.data.skipped[0].code === 'PO_DELIVERY' && rMiss.data.created.length === 1, fmt(rMiss) + JSON.stringify(rMiss.data?.skipped))
const srcMiss = (sql(`alter table maintenance_orders rename to maintenance_orders_hidden`), await get('sources', MD))
sql(`alter table maintenance_orders_hidden rename to maintenance_orders`)
check('sources reports unavailable ones', srcMiss.data.find(s => s.code === 'preventive_maintenance_compliance_pct').available === false)

// Inactivar
check('inactivate a definition', (await call('PATCH', `/indicators/definitions/${lab.id}`, EXEC, { active: false })).data?.active === false)
check('inactive definition rejects new targets (409)', (await tgt({ definitionId: lab.id, validFrom: '2026-01-01', greenThreshold: 1, yellowThreshold: 2 })).status === 409)
bad('SQL: inactive definition cannot receive snapshots', sqlErr(`insert into indicator_snapshots (tenant_id, definition_id, facility_id, period_start, period_end, value, good_direction, status) values ('${T.id}','${lab.id}','${F1}','2026-02-01','2026-02-28',1,'lower','green')`), /inactivo/)
const rInact = await run(AUD, P('2026-05-01', '2026-05-31'))
check('inactive definitions are not calculated', ![...rInact.data.created, ...rInact.data.existing].some(s => s.definitionId === lab.id))

// RLS entre hospitales
const OA = O.tokens.admin
check('other hospital sees no definitions', (await get('definitions', OA)).data?.length === 0)
check('other hospital cannot read a definition by id', (await get(`definitions/${NS}`, OA)).status === 404)
check('other hospital cannot update a definition', (await call('PATCH', `/indicators/definitions/${NS}`, OA, { name: 'hack' })).status === 404)
check('other hospital cannot target a foreign definition', (await post('targets', OA, { definitionId: NS, validFrom: '2026-01-01', greenThreshold: 1, yellowThreshold: 2 })).status >= 400)
check('other hospital sees no snapshots', (await get('snapshots', OA)).data?.total === 0 && (await get('alerts', OA)).data?.count === 0)
check('other hospital cannot read the series', (await get(`definitions/${NS}/series`, OA)).status === 404)
check('other hospital run touches nothing of ours', (await run(OA, P('2026-08-01', '2026-08-31'))).data?.created?.length === 0)
check('RLS: hospital_app without tenant context sees no rows', appSql(`select 1/(case when count(*)=0 then 1 else 0 end) from indicator_definitions`) === 'OK')

// Auditoría
const aud = r => sql(`select count(*) from audit_logs where tenant_id='${T.id}' and ${r}`)
check('audit: definitions created', Number(aud(`resource_type='indicator_definition' and action='CREATE'`)) === 7)
check('audit: definition updates', Number(aud(`resource_type='indicator_definition' and action='UPDATE'`)) >= 2)
check('audit: targets created', Number(aud(`resource_type='indicator_target' and action='CREATE'`)) === 2)
check('audit: every run recorded in the same transaction', Number(aud(`resource_type='indicator_snapshot_run'`)) >= 9)
check('audit: reads of indicator values', Number(aud(`resource_type='indicator_report' and action='READ'`)) >= 5)
check('audit: CSV exports', Number(aud(`resource_type='indicator_report' and action='EXPORT'`)) === 2)
check('audit: a failed run leaves no record', Number(aud(`resource_type='indicator_snapshot_run' and after_summary::text like '%2025-01-01%'`)) === 0)

// Migración reversible
check('permissions registered and wired to roles', sql(`select count(*) from permissions where code like 'indicator:%'`) === '3' && Number(sql(`select count(*) from role_permissions rp join permissions p on p.id=rp.permission_id where p.code like 'indicator:%'`)) >= 6)

report()
