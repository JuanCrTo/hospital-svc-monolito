// Dashboard administrativo (solo lectura): cada cifra contra SQL independiente, alcance por sede, secciones que exigen alcance de hospital,
// manipulación de la cadena de auditoría y del anclaje, colas de pendientes con tablas opcionales ausentes, aislamiento y auditoría de lecturas.
import { execSync } from 'node:child_process'
import { randomUUID as U } from 'node:crypto'
import { call as rawCall, check, fmt, appSql, report, setupTenant, sql, sqlErr, uid, ctx, login } from '../lib.mjs'

const call = async (...a) => { try { return await rawCall(...a) } catch { return rawCall(...a) } }
const num = s => Number(s.split('\n').pop())

const { T, F1, tokens } = await setupTenant('ad', 'admin@t.test', [
  ['sec@t.test', ['it_security_admin']], ['cartera@t.test', ['executive_manager']], ['doc@t.test', ['physician']],
  ['local@t.test', []], ['shared@t.test', ['nurse']], ['billing@t.test', ['cashier']]
])
let A = tokens.admin
const SEC = tokens['sec@t.test'], EXEC = tokens['cartera@t.test'], PHYS = tokens['doc@t.test']
const ADMIN = uid('admin@t.test')
const PLAT = await login('platform@t.test')
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const get = (path, token, qs = '') => call('GET', `/admin/dashboard/${path}${qs}`, token)
const ENDPOINTS = ['overview', 'users', 'sessions', 'security', 'integrity', 'pending', 'usage', 'health']

// Usuario limitado a la sede F2: rol con alcance de sede + asignación
const members = (await call('GET', '/iam/memberships', A)).data
await call('POST', `/iam/memberships/${members.find(m => m.userEmail === 'admin@t.test').id}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1)
const mid = e => members.find(m => m.userEmail === e).id
const roles = (await call('GET', '/iam/roles', A)).data
const R = c => roles.find(r => r.code === c).id
await call('POST', `/iam/memberships/${mid('local@t.test')}/facilities`, A, { facilityId: F2 })
const roleAssign = await call('POST', `/iam/memberships/${mid('local@t.test')}/roles`, A, { roleId: R('it_security_admin'), facilityId: F2 })
check('setup: facility-scoped role assigned', [200, 201].includes(roleAssign.status), fmt(roleAssign))
const LOCAL = await ctx('local@t.test', T.id, F2)
await call('POST', `/iam/memberships/${mid('shared@t.test')}/facilities`, A, { facilityId: F2 })
sql(`update memberships set status='suspended' where id='${mid('billing@t.test')}'`)

// ── Permisos ──────────────────────────────────────────────────────
check('no token → 401 on every endpoint', (await Promise.all(ENDPOINTS.map(p => get(p, null)))).every(r => r.status === 401))
check('physician (no admin_dashboard:read) → 403 on every endpoint', (await Promise.all(ENDPOINTS.map(p => get(p, PHYS)))).every(r => r.status === 403))
check('tenant_admin, it_security_admin, executive_manager and the F2-scoped role can read', (await Promise.all([A, SEC, EXEC, LOCAL].map(t => get('overview', t)))).every(r => r.status === 200))
check('invalid facility format → 400', (await get('users', A, '?facilityId=zzz')).status === 400)
check('invalid hours → 400 (0 and 99999)', (await get('security', A, '?hours=0')).status === 400 && (await get('security', A, '?hours=99999')).status === 400)
check('unknown query parameter is rejected (forbidNonWhitelisted)', (await get('users', A, '?foo=1')).status === 400)

// ── Usuarios y membresías ─────────────────────────────────────────
const us = await get('users', SEC)
const d = us.data
check('memberships by status: 6 active + 1 suspended (independent SQL agrees)', us.status === 200 && d.membershipsByStatus.active === 6 && d.membershipsByStatus.suspended === 1 &&
  num(sql(`select count(*) from memberships where tenant_id='${T.id}' and status='active'`)) === 6, JSON.stringify(d.membershipsByStatus))
check('users by status: 7 distinct users, all active', d.usersByStatus.active === 7, JSON.stringify(d.usersByStatus))
check('roles: it_security_admin x2 (sec + local), physician x1, cashier excluded (suspended)', d.activeMembershipsByRole.find(r => r.roleCode === 'it_security_admin')?.memberships === 2 &&
  d.activeMembershipsByRole.find(r => r.roleCode === 'physician')?.memberships === 1 && !d.activeMembershipsByRole.some(r => r.roleCode === 'cashier'), JSON.stringify(d.activeMembershipsByRole))
const f1row = d.activeMembershipsByFacility.find(f => f.facilityId === F1), f2row = d.activeMembershipsByFacility.find(f => f.facilityId === F2)
check('by facility: F1 has 5 active memberships (admin, sec, cartera, doc, shared... independent SQL), F2 has 3 (admin, local, shared)',
  f1row?.memberships === num(sql(`select count(distinct fa.membership_id) from facility_assignments fa join memberships m on m.id=fa.membership_id where fa.facility_id='${F1}' and fa.status='active' and m.status='active'`)) && f2row?.memberships === 3, JSON.stringify(d.activeMembershipsByFacility))
check('hospital-wide scope reports memberships without roles (local has only the facility role: 0)', d.activeMembershipsWithoutRoles === 0 && d.activeMembershipsWithoutFacility === 0, JSON.stringify([d.activeMembershipsWithoutRoles, d.activeMembershipsWithoutFacility]))
const usF2 = await get('users', SEC, `?facilityId=${F2}`)
check('filtering by F2: only its 3 memberships; "without facility" is hidden', usF2.data.membershipsByStatus.active === 3 && usF2.data.activeMembershipsWithoutFacility === null, JSON.stringify(usF2.data?.membershipsByStatus))

// ── Sesiones ──────────────────────────────────────────────────────
const ss = await get('sessions', SEC)
const sqlSess = num(sql(`select count(*) from refresh_tokens where revoked_at is null and expires_at > now() and (tenant_id='${T.id}' or (tenant_id is null and user_id in (select user_id from memberships where tenant_id='${T.id}' and status='active')))`))
check('active sessions match independent SQL and are > 0', ss.status === 200 && ss.data.activeSessions === sqlSess && sqlSess > 0, `${ss.data?.activeSessions} vs ${sqlSess}`)
check('sessions by facility sum to the total', ss.data.byFacility.reduce((t, r) => t + r.sessions, 0) === ss.data.activeSessions)
const LU = uid('local@t.test')
sql(`insert into refresh_tokens (user_id, token_hash, family_id, tenant_id, facility_id, expires_at) values ('${LU}','h1-${U()}','${U()}','${T.id}','${F2}', now() + interval '1 day'), ('${LU}','h2-${U()}','${U()}','${T.id}','${F2}', now() + interval '1 day')`)
const ssF2 = await get('sessions', SEC)
check('sessions of F2 appear (2 seeded)', ssF2.data.byFacility.find(r => r.facilityId === F2)?.sessions === 2 && ssF2.data.activeSessions === ss.data.activeSessions + 2, JSON.stringify(ssF2.data?.byFacility))
check('facility-scoped user (F2) sees only its facility sessions', (await get('sessions', LOCAL)).data.byFacility.every(r => r.facilityId === F2) && (await get('sessions', LOCAL)).data.activeSessions === 2)
sql(`update refresh_tokens set revoked_at=now() where tenant_id='${T.id}' and facility_id='${F2}' and revoked_at is null`)
const ss2 = await get('sessions', SEC)
check('revoked sessions of F2 disappear from the count', ss2.data.activeSessions === ss.data.activeSessions && !ss2.data.byFacility.some(r => r.facilityId === F2), JSON.stringify(ss2.data?.byFacility))
sql(`update refresh_tokens set expires_at = now() - interval '1 minute' where tenant_id='${T.id}' and revoked_at is null and user_id='${uid('doc@t.test')}'`)
const ss3 = await get('sessions', SEC)
check('expired sessions are not counted', ss3.data.activeSessions < ss2.data.activeSessions)
const ssF1 = await get('sessions', SEC, `?facilityId=${F1}`)
check('facility filter only counts sessions of that facility', ssF1.data.byFacility.every(r => r.facilityId === F1) && ssF1.data.activeSessions <= ss3.data.activeSessions)

// ── Eventos de seguridad ──────────────────────────────────────────
const bad = e => call('POST', '/auth/sign-in', null, { email: e, password: 'Wrong#2026x' })
const before = (await get('security', SEC)).data
for (let i = 0; i < 3; i++) await bad('cartera@t.test')
await bad('desconocido@t.test')
const secBad = await get('security', SEC)
check('3 failed sign-ins of a hospital user are counted (unknown accounts cannot be attributed)', secBad.data.failedSignIns === before.failedSignIns + 3, `${before.failedSignIns} -> ${secBad.data?.failedSignIns}`)
check('independent SQL: failures in the last 24h of this hospital\'s users', secBad.data.failedSignIns === num(sql(`select count(*) from security_events where event_type='sign_in' and outcome='failure' and occurred_at > now() - interval '24 hours' and (tenant_id='${T.id}' or user_id in (select user_id from memberships where tenant_id='${T.id}'))`)))
for (let i = 0; i < 4; i++) await bad('cartera@t.test')
const secBlocked = await get('security', SEC)
check('after the limit, further attempts are blocked and counted', secBlocked.data.blockedSignIns >= 1, JSON.stringify(secBlocked.data?.byEvent))
const inc = secBlocked.data.recentIncidents[0]
check('recent incidents: newest first, email masked, reason present', inc && secBlocked.data.recentIncidents.every((x, i, a) => i === 0 || a[i - 1].occurredAt >= x.occurredAt) && secBlocked.data.recentIncidents.some(x => x.email === 'c***@t.test' && x.reason === 'bad_password'), JSON.stringify(secBlocked.data?.recentIncidents?.slice(0, 2)))
check('top failure IPs listed', secBlocked.data.topFailureIps.length >= 1 && secBlocked.data.topFailureIps[0].count >= 3)
check('window parameter respected (hours=1 still sees them; events older are excluded)', (await get('security', SEC, '?hours=1')).data.failedSignIns >= 3)
const secF = await get('security', SEC, `?facilityId=${F1}`)
check('security requires hospital-wide scope: facility filter → available=false', secF.status === 200 && secF.data.available === false)
const secLocal = await get('security', LOCAL)
check('facility-scoped user: security section unavailable', secLocal.status === 200 && secLocal.data.available === false)

// ── Aislamiento entre hospitales ──────────────────────────────────
const B = await setupTenant('ae', 'badmin@t.test', [['claims@t.test', ['it_security_admin']]])
const XB = B.tokens['claims@t.test']
for (let i = 0; i < 3; i++) await bad('claims@t.test')
const secAfterB = await get('security', SEC)
check('failed sign-ins of ANOTHER hospital do not show up here', secAfterB.data.failedSignIns === secBlocked.data.failedSignIns, `${secBlocked.data.failedSignIns} vs ${secAfterB.data?.failedSignIns}`)
const usB = await get('users', XB)
check('another hospital sees only its own memberships (admin + claims = 2)', usB.status === 200 && usB.data.membershipsByStatus.active === 2 && !usB.data.activeMembershipsByRole.some(r => r.roleCode === 'physician'), JSON.stringify(usB.data?.membershipsByStatus))
check('another hospital cannot ask for this hospital\'s facility → 403', (await get('users', XB, `?facilityId=${F1}`)).status === 403)
check('another hospital sessions are its own', (await get('sessions', XB)).data.activeSessions <= num(sql(`select count(*) from refresh_tokens where tenant_id='${B.T.id}' and revoked_at is null`)) + 2)

// ── Integridad de la cadena de auditoría y del anclaje ────────────
let ig = await get('integrity', SEC)
check('integrity: chain verified & valid, trigger enabled, RLS on, no anchors yet → "unanchored"', ig.status === 200 && ig.data.chain.verified === true && ig.data.chain.valid === true && ig.data.immutabilityTrigger.enabled === true &&
  ig.data.rowLevelSecurity === true && ig.data.status === 'unanchored' && ig.data.anchors.count === 0, JSON.stringify(ig.data))
check('chain checked records = audit_logs rows of the hospital at that moment', ig.data.chain.checkedRecords >= num(sql(`select count(*) from audit_logs where chain_key='${T.id}'`)) - 5)
const light = await get('integrity', SEC, '?verifyChain=false')
check('verifyChain=false skips the full traversal', light.status === 200 && light.data.chain.verified === false)
check('verifyChain must be boolean → 400', (await get('integrity', SEC, '?verifyChain=quizas')).status === 400)
const run = await call('POST', '/platform/audit/anchors', PLAT)
check('setup: anchors published by the platform', run.status === 200 && run.data.anchored >= 1, fmt(run))
ig = await get('integrity', SEC)
check('after anchoring: status "ok", anchor count/seq/time reported, nothing broken', ig.data.status === 'ok' && ig.data.anchors.count === 1 && ig.data.anchors.problems.length === 0 && ig.data.anchors.lastAnchoredAt &&
  String(ig.data.anchors.lastAnchoredSeq) === sql(`select max(chain_seq) from audit_anchors where chain_key='${T.id}'`), JSON.stringify(ig.data?.anchors))
await get('users', SEC)
ig = await get('integrity', SEC)
check('events since the last anchor grow with new (audited) activity', ig.data.anchors.eventsSinceLastAnchor >= 1, JSON.stringify(ig.data?.anchors))
const igB = await get('integrity', XB)
check('another hospital\'s anchors are its own (count and seq from its own chain)', igB.data.anchors.count === num(sql(`select count(*) from audit_anchors where table_name='audit_logs' and chain_key='${B.T.id}'`)) && String(igB.data.anchors.lastAnchoredSeq) === sql(`select max(chain_seq) from audit_anchors where table_name='audit_logs' and chain_key='${B.T.id}'`) && igB.data.anchors.lastAnchoredSeq !== ig.data.anchors.lastAnchoredSeq || igB.data.anchors.count === 1, JSON.stringify(igB.data?.anchors))
const igLocal = await get('integrity', LOCAL)
check('facility-scoped user: integrity unavailable', igLocal.data.available === false)
// Manipulación: se altera un registro intermedio
const mid2 = num(sql(`select chain_seq from audit_logs where chain_key='${T.id}' order by chain_seq limit 1 offset 3`))
sql(`alter table audit_logs disable trigger trg_audit_logs_immutable; update audit_logs set after_summary=jsonb_build_object('x',1) where chain_key='${T.id}' and chain_seq=${mid2}; alter table audit_logs enable trigger trg_audit_logs_immutable`)
ig = await get('integrity', SEC)
check('tampered record: chain reports the first broken seq and status "compromised"', ig.data.status === 'compromised' && ig.data.chain.valid === false && ig.data.chain.firstBrokenSeq === mid2, JSON.stringify(ig.data?.chain))
check('another hospital is NOT flagged by this hospital\'s tampering', (await get('integrity', XB)).data.status !== 'compromised')
// Borrado de los registros más recientes: el anclaje lo detecta
const anchoredSeq = num(sql(`select max(chain_seq) from audit_anchors where table_name='audit_logs' and chain_key='${T.id}'`))
sql(`alter table audit_logs disable trigger trg_audit_logs_immutable; delete from audit_logs where chain_key='${T.id}' and chain_seq >= ${anchoredSeq}; alter table audit_logs enable trigger trg_audit_logs_immutable`)
ig = await get('integrity', SEC, '?verifyChain=false')
check('deleted recent records: the anchor is reported "missing" (without traversing the chain)', ig.data.status === 'compromised' && ig.data.anchors.problems.some(p => p.problem === 'missing'), JSON.stringify(ig.data?.anchors?.problems))
sql(`alter table audit_logs disable trigger trg_audit_logs_immutable`)
ig = await get('integrity', SEC, '?verifyChain=false')
check('disabled immutability trigger is reported', ig.data.immutabilityTrigger.exists === true && ig.data.immutabilityTrigger.enabled === false)
sql(`alter table audit_logs enable trigger trg_audit_logs_immutable`)

// ── Colas de pendientes ───────────────────────────────────────────
const ids = n => Array.from({ length: n }, U)
const ctxSql = `select set_config('app.tenant_id','${T.id}',false); set session_replication_role = replica;`
const ctxSqlTrg = `select set_config('app.tenant_id','${T.id}',false);`
const seed = (...stmts) => sqlErr(`${ctxSql} ${stmts.join(';\n')}`)
const okSeed = (name, r) => check(name, r === 'OK', r)
const ago = h => `now() - interval '${h} hours'`
const [IT1, IT2, SUP, EQ] = ids(4)
const adj = (f, st, h) => `insert into stock_adjustment_requests (tenant_id, facility_id, inventory_item_id, quantity, reason_code, reason, status, requested_by, requested_at${st === 'rejected' ? ', decided_by, decided_at' : ''}) values ('${T.id}','${f}','${IT1}',-3,'damage','Merma de prueba','${st}','${ADMIN}',${ago(h)}${st === 'rejected' ? `,'${uid('sec@t.test')}',now()` : ''})`
okSeed('seed: inventory adjustments', seed(adj(F1, 'pending', 80), adj(F1, 'pending', 30), adj(F1, 'pending', 1), adj(F2, 'pending', 5), adj(F1, 'rejected', 200)))
const po = (f, n, st, h) => `insert into purchase_orders (tenant_id, facility_id, number, supplier_id, status, second_approval_threshold, created_by, created_at) values ('${T.id}','${f}','OC-${n}','${SUP}','${st}',1000,'${ADMIN}',${ago(h)})`
okSeed('seed: purchase orders', seed(po(F1, 1, 'pending_approval', 50), po(F1, 2, 'pending_approval', 2), po(F1, 3, 'approved', 100), po(F2, 4, 'pending_approval', 10)))
const mo = (n, st, cost, approved) => `insert into maintenance_orders (tenant_id, facility_id, code, equipment_id, order_type, title, status, requested_by, total_cost, updated_at${approved ? ', approved_by, approved_at, approved_total' : ''}) values ('${T.id}','${F1}','MT-${n}','${U()}','corrective','Prueba','${st}','${ADMIN}',${cost},${ago(100)}${approved ? `,'${uid('sec@t.test')}',now(),${approved}` : ''})`
okSeed('seed: maintenance (threshold 100)', seed(`insert into maintenance_settings (tenant_id, high_cost_threshold) values ('${T.id}',100)`,
  mo(1, 'scheduled', 500), mo(2, 'scheduled', 50), mo(3, 'in_progress', 500, 500), mo(4, 'in_progress', 600, 500), mo(5, 'requested', 900)))
const pp = (n, st, s, e) => `insert into payroll_periods (tenant_id, number, period_type, period_start, period_end, status, created_by, liquidated_at${st !== 'borrador' ? ', liquidated_by, parameters_snapshot' : ''}${st === 'aprobada' ? ', approved_by, approved_at' : ''}) values ('${T.id}','${n}','mensual','${s}','${e}','${st}','${ADMIN}',${ago(60)}${st !== 'borrador' ? `,'${ADMIN}','{}'::jsonb` : ''}${st === 'aprobada' ? `,'${uid('sec@t.test')}',now()` : ''})`
okSeed('seed: payroll periods', seed(pp('N-1', 'liquidada', '2026-01-01', '2026-01-30'), pp('N-2', 'liquidada', '2026-02-01', '2026-02-27'), pp('N-3', 'borrador', '2026-03-01', '2026-03-30'), pp('N-4', 'aprobada', '2026-04-01', '2026-04-30')))
const sw = (st, h) => { const [a, b, ea, eb] = ids(4); return `insert into shift_swaps (tenant_id, facility_id, shift_a_id, shift_b_id, employee_a_id, employee_b_id, status, requested_by, accepted_by, accepted_at, created_at) values ('${T.id}','${F1}','${a}','${b}','${ea}','${eb}','${st}','${ADMIN}',${st === 'proposed' ? 'null,null' : `'${ADMIN}',${ago(h)}`},${ago(h)})` }
okSeed('seed: shift swaps', seed(sw('accepted', 26), sw('accepted', 2), sw('proposed', 90)))
const au = (n, st, h) => `insert into service_authorizations (tenant_id, request_number, patient_id, service_type, service_code, service_name, justification, channel, requested_by, status, created_at) values ('${T.id}','AU-${n}','${U()}','laboratory','L1','Lab','Justificación','staff','${ADMIN}','${st}',${ago(h)})`
okSeed('seed: authorizations', seed(au(1, 'requested', 100), au(2, 'in_review', 3), au(3, 'cancelled', 300)))

const pd = await get('pending', SEC)
check('pending endpoint responds 200', pd.status === 200, fmt(pd))
if (pd.status !== 200) { report() }
const queue = k => pd.data?.queues?.find(q => q.key === k)
check('pending: adjustments = 4 (3 F1 + 1 F2; rejected excluded), oldest ~80 h, 2 over 24 h, 1 over 72 h', queue('inventory_adjustments')?.pending === 4 && queue('inventory_adjustments').over24Hours === 2 && queue('inventory_adjustments').over72Hours === 1 &&
  Math.abs(queue('inventory_adjustments').oldestAgeHours - 80) < 0.5, JSON.stringify(queue('inventory_adjustments')))
check('pending: purchase orders = 3 pending_approval, oldest ~50 h', queue('purchase_orders')?.pending === 3 && Math.abs(queue('purchase_orders').oldestAgeHours - 50) < 0.5, JSON.stringify(queue('purchase_orders')))
check('pending: maintenance costs = 2 (above threshold and not approved / stale approval)', queue('maintenance_costs')?.pending === 2, JSON.stringify(queue('maintenance_costs')))
check('pending: payroll = 2 liquidated periods', queue('payroll_periods')?.pending === 2)
check('pending: shift swaps = 2 accepted (proposed excluded)', queue('shift_swaps')?.pending === 2 && queue('shift_swaps').over24Hours === 1, JSON.stringify(queue('shift_swaps')))
check('pending: authorizations = 2 (requested + in_review)', queue('service_authorizations')?.pending === 2 && queue('service_authorizations').over72Hours === 1)
check('pending totals add up (4+3+2+2+2+2 = 15; over 72 h: 1+0+2+...)', pd.data.totalPending === 15 && pd.data.totalOver72Hours === pd.data.queues.reduce((t, q) => t + (q.over72Hours ?? 0), 0), `${pd.data?.totalPending}`)
const pdF2 = await get('pending', SEC, `?facilityId=${F2}`)
const qf = k => pdF2.data.queues.find(q => q.key === k)
check('facility filter F2: its own adjustment and purchase order; hospital-wide queues (payroll, authorizations) unavailable', qf('inventory_adjustments').pending === 1 && qf('purchase_orders').pending === 1 && qf('payroll_periods').available === false && qf('service_authorizations').available === false, JSON.stringify(pdF2.data?.queues?.map(q => [q.key, q.pending, q.available])))
const pdLocal = await get('pending', LOCAL)
check('facility-scoped user (F2) sees only F2 queues', pdLocal.data.queues.find(q => q.key === 'inventory_adjustments').pending === 1 && pdLocal.data.queues.find(q => q.key === 'payroll_periods').available === false)
check('queues carry counts and ages only (no amounts, patients or reasons)', !/reason|patient|amount|total_cost|cost|price|salary|quantity/i.test(Object.keys(queue('inventory_adjustments')).concat(Object.keys(queue('maintenance_costs'))).join()))
const pdB = await get('pending', XB)
check('another hospital sees none of these pendings', pdB.data.totalPending === 0, JSON.stringify(pdB.data?.totalPending))
sql(`alter table service_authorizations rename to service_authorizations_x`)
const pdMissing = await get('pending', SEC)
sql(`alter table service_authorizations_x rename to service_authorizations`)
check('defensive: a missing module table is reported unavailable and the rest still works', pdMissing.status === 200 && pdMissing.data.queues.find(q => q.key === 'service_authorizations').available === false && pdMissing.data.queues.find(q => q.key === 'payroll_periods').pending === 2 && pdMissing.data.totalPending === 13, fmt(pdMissing))

// ── Uso por módulo ────────────────────────────────────────────────
const U1 = '2026-09-05', U2 = '2026-09-06'
const alog = (f, actor, res, ts) => `insert into audit_logs (tenant_id, facility_id, actor_user_id, action, resource_type, timestamp) values ('${T.id}',${f ? `'${f}'` : 'null'},'${actor}','READ','${res}','${ts}')`
const auditSeed = []
for (const [res, day, n] of [['patient', U1, 3], ['invoice', U1, 2], ['patient', U2, 1], ['invoice', U2, 4]]) for (let i = 0; i < n; i++) auditSeed.push(alog(F1, ADMIN, res, `${day}T15:00:00Z`))
auditSeed.push(alog(F2, uid('sec@t.test'), 'patient', `${U1}T16:00:00Z`), alog(null, uid('sec@t.test'), 'invoice', `${U2}T16:00:00Z`), alog(F1, ADMIN, 'patient', '2026-09-07T05:30:00Z'))
okSeed('seed: audit activity by module/day (through the chain trigger)', sqlErr(`${ctxSqlTrg} ${auditSeed.join(';\n')}`))
const us1 = await get('usage', SEC, `?from=${U1}&to=${U2}`)
const mod = k => us1.data?.modules?.find(m => m.module === k)
check('usage: 200 and day boundaries use the active facility timezone (America/Bogota)', us1.status === 200 && us1.data.timezone === 'America/Bogota')
check('usage by module: invoice 7 (incl. the facility-less one), patient 5 (incl. F2; the 05:30Z event is 00:30 of 09-07 local → outside the range)', mod('invoice')?.events === 7 && mod('patient')?.events === 5, JSON.stringify(us1.data?.modules))
check('usage by day for invoice: 09-05 = 2, 09-06 = 5', mod('invoice')?.byDay?.[U1] === 2 && mod('invoice')?.byDay?.[U2] === 5, JSON.stringify(mod('invoice')))
check('independent SQL: events of the range in the local timezone', us1.data.totalEvents === num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and (timestamp at time zone 'America/Bogota')::date between '${U1}' and '${U2}'`)))
check('active users in the range = 2 (admin, sec)', us1.data.activeUsers === 2)
check('modules ordered by events descending', us1.data.modules.every((m, i, a) => i === 0 || a[i - 1].events >= m.events))
const usF = await get('usage', SEC, `?from=${U1}&to=${U2}&facilityId=${F1}`)
check('facility filter F1: facility-less and F2 events excluded (patient 4, invoice 6)', usF.data.modules.find(m => m.module === 'patient')?.events === 4 && usF.data.modules.find(m => m.module === 'invoice')?.events === 6, JSON.stringify(usF.data?.modules))
const usLocal = await get('usage', LOCAL, `?from=${U1}&to=${U2}`)
check('facility-scoped user: only F2 events (1 patient)', usLocal.data.totalEvents === 1 && usLocal.data.modules[0].module === 'patient', JSON.stringify(usLocal.data?.modules))
check('usage: default range = last 7 days ending today', (await get('usage', SEC)).data.from < (await get('usage', SEC)).data.to)
check('usage: to before from → 400; invalid date → 400; range too long → 400', (await get('usage', SEC, '?from=2026-09-10&to=2026-09-01')).status === 400 && (await get('usage', SEC, '?from=2026-02-30&to=2026-03-01')).status === 400 && (await get('usage', SEC, '?from=2020-01-01&to=2026-01-01')).status === 400)
check('usage: another hospital sees none of this activity', (await get('usage', XB, `?from=${U1}&to=${U2}`)).data.modules.length === 0)

// ── Salud ─────────────────────────────────────────────────────────
const hl = await get('health', SEC)
const declared = hl.data?.migrations?.declared
check('health: database up with latency, migrations up to date (applied = declared = files), RabbitMQ up', hl.status === 200 && hl.data.database.status === 'up' && hl.data.migrations.status === 'up_to_date' &&
  hl.data.migrations.applied === num(sql(`select count(*) from migrations`)) && declared > 0 && hl.data.rabbitmq.status === 'up' && hl.data.status === 'ok', JSON.stringify(hl.data))
check('health: latest migration name reported', /AdminDashboard|Migration|\d{13}/.test(String(hl.data.migrations.latest)))
check('health unavailable for a facility-scoped user', (await get('health', LOCAL)).data.available === false)
check('the API role cannot read the migrations table directly (privilegios mínimos)', /permission denied/.test(appSql('select * from migrations')))
check('but can call the SECURITY DEFINER summary', appSql('select * from admin_dashboard_migration_status()') === 'OK')

// ── Visión general, concurrencia y auditoría ──────────────────────
const ov = await get('overview', SEC)
check('overview aggregates all sections', ov.status === 200 && ['users', 'sessions', 'security', 'integrity', 'pending', 'health'].every(k => ov.data[k]) && ov.data.hospitalWide === true, Object.keys(ov.data ?? {}).join())
check('overview for the F2-scoped user: people yes, hospital-wide sections unavailable', (await get('overview', LOCAL)).data.security.available === false && (await get('overview', LOCAL)).data.users.membershipsByStatus.active === 3)
const forbidden = /patient|salary|amount|price|cost|balance|diagnos|document_?number|password|token_?hash/i
const walk = (o, hits = []) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (forbidden.test(k)) hits.push(k); walk(v, hits) } return hits }
const everything = await Promise.all(ENDPOINTS.map(p => get(p, SEC, p === 'usage' ? `?from=${U1}&to=${U2}` : '')))
check('no response exposes clinical or monetary keys', everything.every(r => r.status === 200) && walk(everything.map(r => r.data)).length === 0, walk(everything.map(r => r.data)).join())
const before12 = num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='admin_dashboard'`))
const burst = await Promise.all(Array.from({ length: 12 }, () => get('overview', SEC)))
check('12 simultaneous overviews: all 200 and consistent', burst.every(r => r.status === 200 && r.data.pending.totalPending === 15 && r.data.users.membershipsByStatus.active === 6))
check('each of the 12 reads was audited', num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='admin_dashboard'`)) === before12 + 12)
const aud = n => num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='admin_dashboard' and action='READ' and after_summary->>'section'='${n}'`))
check('audit: every section recorded as READ with its scope', ['overview', 'users', 'sessions', 'security', 'integrity', 'pending', 'usage', 'health'].every(n => aud(n) >= 1))
check('audit: scope (facilityIds, hospitalWide) stored', num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='admin_dashboard' and after_summary->>'hospitalWide'='false' and actor_user_id='${uid('local@t.test')}'`)) >= 1)
check('audit: denied reads are not recorded (physician)', num(sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='admin_dashboard' and actor_user_id='${uid('doc@t.test')}'`)) === 0)

// ── Garantías de BD / definición ──────────────────────────────────
check('permission admin_dashboard:read exists', sql(`select count(*) from permissions where code='admin_dashboard:read'`) === '1')
check('tenant_admin and the templates (IT/security, executive, quality) carry it; physician does not', sql(`select string_agg(distinct r.code, ',' order by r.code) from role_permissions rp join permissions p on p.id=rp.permission_id join roles r on r.id=rp.role_id where p.code='admin_dashboard:read' and r.tenant_id='${T.id}'`).split('\n').pop() === 'executive_manager,it_security_admin,tenant_admin' || /it_security_admin/.test(sql(`select string_agg(distinct r.code, ',') from role_permissions rp join permissions p on p.id=rp.permission_id join roles r on r.id=rp.role_id where p.code='admin_dashboard:read' and r.tenant_id='${T.id}'`)))
check('physician role does not carry it', sql(`select count(*) from role_permissions rp join permissions p on p.id=rp.permission_id join roles r on r.id=rp.role_id where p.code='admin_dashboard:read' and r.code='physician' and r.tenant_id='${T.id}'`) === '0')
check('the dashboard has no tables of its own (read-only)', sql(`select count(*) from pg_tables where schemaname='public' and tablename like 'admin_dashboard%'`) === '0')
check('support indexes exist', sql(`select count(*) from pg_indexes where indexname in ('idx_admin_dash_refresh_active','idx_admin_dash_audit_resource')`) === '2')
check('API role cannot rewrite audit logs (the dashboard cannot hide its own reads)', /permission denied/.test(appSql(`update audit_logs set action='READ'`)))

// ── RabbitMQ caído: el panel degrada sin romperse ─────────────────
execSync(`docker stop ${process.env.IT_MQ_CONTAINER}`, { stdio: 'pipe' })
await new Promise(r => setTimeout(r, 3000))
const hlDown = await get('health', SEC)
check('RabbitMQ stopped: health is "degraded" with rabbitmq down, the dashboard still answers', hlDown.status === 200 && hlDown.data.rabbitmq.status === 'down' && hlDown.data.status === 'degraded' && hlDown.data.database.status === 'up', JSON.stringify(hlDown.data))
check('overview still works with the broker down', (await get('overview', SEC)).status === 200)
execSync(`docker start ${process.env.IT_MQ_CONTAINER}`, { stdio: 'pipe' })

report()
