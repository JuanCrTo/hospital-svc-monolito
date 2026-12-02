// Fase 1 · punto 3: bitácora inmutable y encadenada, eventos de autenticación, límite de intentos, IP confiable, lecturas auditadas.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { appSql, call, check, ctx, fmt, login, report, sql, sqlErr, uid } from '../lib.mjs'
const require = createRequire(fileURLToPath(new URL('../../../package.json', import.meta.url)))
const amqp = require('amqplib')
const MQ = `amqp://guest:guest@127.0.0.1:${process.env.IT_MQ_PORT ?? 55672}`

const signIn = (email, password = 'Pass#2026x', headers = {}) => call('POST', '/auth/sign-in', null, { email, password }, headers)
const lastEvent = where => sql(`select event_type||'|'||outcome||'|'||coalesce(details->>'reason','') from security_events where ${where} order by chain_seq desc limit 1`)
const queueCount = async () => {
  const conn = await amqp.connect(MQ)
  const ch = await conn.createChannel()
  const q = await ch.assertQueue('forgot_password_email_queue', { durable: true })
  await ch.purgeQueue('forgot_password_email_queue')
  await conn.close()
  return q.messageCount
}

// ── Preparación ─────────────────────────────────────────────────
const P = await login('platform@t.test')
const T = (await call('POST', '/platform/tenants', P, { name: 'H', slug: 'hh', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'admin@t.test' })).data
let A = await login('admin@t.test')
const F1 = (await call('GET', '/iam/facilities', A)).data[0].id
const roles = (await call('GET', '/iam/roles', A)).data
const R = c => roles.find(r => r.code === c).id
for (const [email, role] of [['doc@t.test', 'physician'], ['local@t.test', 'nurse']]) {
  const m = (await call('POST', '/iam/memberships', A, { email, roleIds: [R(role)] })).data
  await call('POST', `/iam/memberships/${m.id}/facilities`, A, { facilityId: F1 })
}
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F1 })
A = await ctx('admin@t.test', T.id, F1)
const pid = (await call('POST', '/portal/auth/register', null, { hospitalSlug: 'hh', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '1', firstname: 'Ana', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })).data.patientId
const D1 = await ctx('doc@t.test', T.id, F1)
const enc = (await call('POST', '/clinical/encounters', D1, { patientId: pid, providerId: uid('doc@t.test') })).data
check('setup', !!enc?.id && !!pid)

// ── A. Integridad de la bitácora ─────────────────────────────────
check('API role cannot UPDATE audit_logs', /permission denied/.test(appSql('update audit_logs set action=action')))
check('API role cannot DELETE audit_logs', /permission denied/.test(appSql('delete from audit_logs')))
check('API role cannot TRUNCATE audit_logs', /permission denied/.test(appSql('truncate audit_logs')))
check('API role cannot UPDATE security_events', /permission denied/.test(appSql('update security_events set outcome=outcome')))
check('API role cannot TRUNCATE any table (patients)', /permission denied/.test(appSql('truncate patients cascade')))
check('even the owner cannot TRUNCATE audit_logs (trigger)', /append-only/.test(sqlErr('truncate audit_logs cascade')))
let integ = await call('GET', '/audit/integrity', A)
check('tenant chain valid after normal activity', integ.status === 200 && integ.data?.chain?.valid === true && integ.data.chain.checked > 3, fmt(integ))
await Promise.all(Array.from({ length: 15 }, (_, i) => call('POST', '/iam/departments', A, { facilityId: F1, name: `D${i}`, code: `D${i}` })))
integ = await call('GET', '/audit/integrity', A)
check('chain stays valid under 15 concurrent writes', integ.data?.chain?.valid === true, fmt(integ))
check('chain sequence has no gaps or duplicates', sql(`select count(*)=max(chain_seq) and count(distinct chain_seq)=count(*) from audit_logs where chain_key='${T.id}'`) === 't')
sql(`alter table audit_logs disable trigger trg_audit_logs_immutable; update audit_logs set after_summary='{\\"tampered\\":true}' where chain_key='${T.id}' and chain_seq=3; alter table audit_logs enable trigger trg_audit_logs_immutable`)
integ = await call('GET', '/audit/integrity', A)
check('tampering with a record is detected (first broken link = 3)', integ.data?.chain?.valid === false && integ.data.chain.firstBrokenSeq === 3, fmt(integ))
check('platform can verify any hospital chain', (await call('GET', `/platform/audit/integrity?tenantId=${T.id}`, P)).data?.valid === false)
check('hospital admin cannot use platform integrity', (await call('GET', `/platform/audit/integrity?tenantId=${T.id}`, A)).status === 403)

// ── B. Eventos de seguridad y límite de intentos ───────────────────
const bad = await signIn('local@t.test', 'Wrong#2026x')
const unknown = await signIn('nobody@t.test', 'Wrong#2026x')
check('failed sign-ins answer the same 401', bad.status === 401 && unknown.status === 401 && bad.message === unknown.message)
check('bad password recorded', lastEvent(`email='local@t.test'`) === 'sign_in|failure|bad_password')
check('unknown account recorded (no tenant)', lastEvent(`email='nobody@t.test' and tenant_id is null`) === 'sign_in|failure|unknown_account')
await signIn('local@t.test')
check('successful sign-in recorded with hospital', sql(`select outcome||'|'||(tenant_id='${T.id}')::text from security_events where email='local@t.test' order by chain_seq desc limit 1`) === 'success|true')
await signIn('doc@t.test', 'Wrong#2026x', { 'x-forwarded-for': '6.6.6.6' })
check('spoofed X-Forwarded-For is ignored (no trusted proxy)', sql(`select ip from security_events where email='doc@t.test' order by chain_seq desc limit 1`) !== '6.6.6.6')
for (let i = 0; i < 4; i++) await signIn('local@t.test', 'Wrong#2026x')
const locked = await signIn('local@t.test')
check('6th attempt after 5 failures → 429 even with the right password', locked.status === 429, fmt(locked))
check('blocked attempt recorded', lastEvent(`email='local@t.test'`) === 'sign_in|blocked|')
check('other accounts are not affected', (await signIn('doc@t.test')).status === 201)
check('security_events chain valid before tampering', (await call('GET', '/platform/audit/integrity', P)).data?.valid === true)
sql(`alter table security_events disable trigger trg_security_events_immutable; update security_events set occurred_at=occurred_at-interval '16 minutes' where email='local@t.test'; alter table security_events enable trigger trg_security_events_immutable`)
check('lock expires after the window', (await signIn('local@t.test')).status === 201)
const rt = (await signIn('doc@t.test')).data.refresh_token
await call('POST', '/auth/refresh', null, { refreshToken: rt })
await call('POST', '/auth/refresh', null, { refreshToken: rt })
check('refresh token reuse recorded as blocked', sql(`select count(*) from security_events where event_type='refresh_reuse' and user_id='${uid('doc@t.test')}'`) === '1')
await call('POST', '/auth/context', await login('doc@t.test'), { tenantId: T.id, facilityId: F1 })
check('context switch recorded', lastEvent(`user_id='${uid('doc@t.test')}' and event_type='context_switch'`) === 'context_switch|success|')
await queueCount()
const fr = []
for (let i = 0; i < 4; i++) fr.push(await call('POST', '/auth/password-reset', null, { email: 'doc@t.test' }))
check('forgot-password over the limit answers the same 200', fr.every(r => r.status === 200 && JSON.stringify(r.data) === JSON.stringify(fr[0].data)))
check('only 3 reset emails sent in the window', (await queueCount()) === 3)
check('4th request recorded as blocked', lastEvent(`email='doc@t.test' and event_type='password_reset_request'`) === 'password_reset_request|blocked|')
const conf = await call('POST', '/auth/password-reset/confirm', null, { token: 'nope', password: 'Nueva#2026x' })
check('invalid reset confirm recorded without tenant', conf.status === 400 && lastEvent(`event_type='password_reset_confirm'`).startsWith('password_reset_confirm|failure|'))
const ps = await call('GET', '/platform/audit/security-events?email=nobody@t.test', P)
check('platform lists events without hospital', ps.status === 200 && ps.data?.length >= 1 && ps.data[0].tenantId === null, fmt(ps))
const ts = await call('GET', '/audit/security-events?limit=500', A)
check('hospital sees only its own events', ts.status === 200 && ts.data.length > 0 && ts.data.every(e => e.tenantId === T.id), fmt(ts))
const secInteg = (await call('GET', '/platform/audit/integrity', P)).data
check('security_events chain detects the occurred_at rewrite done by this test', secInteg?.valid === false && secInteg.firstBrokenSeq === Number(sql(`select min(chain_seq) from security_events where email='local@t.test'`)), JSON.stringify(secInteg))

// ── C. Lecturas de datos clínicos ─────────────────────────────────
const D = await ctx('doc@t.test', T.id, F1)
const before = Number(sql(`select count(*) from audit_logs where action='READ'`))
const g = await call('GET', `/clinical/encounters/${enc.id}`, D)
check('encounter read allowed', g.status === 200, fmt(g))
check('encounter read audited with patient', sql(`select resource_type||'|'||(after_summary->>'patientId') from audit_logs where action='READ' order by chain_seq desc limit 1`) === `encounter|${pid}`)
await call('GET', `/patients/${pid}`, A)
check('patient record read audited', sql(`select resource_type||'|'||resource_id from audit_logs where action='READ' and resource_type='patient' order by timestamp desc limit 1`) === `patient|${pid}`)
await call('GET', '/patients?firstname=Ana', A)
check('patient search audited with filters and result count (no personal data)', sql(`select (after_summary->'filters')::text||'|'||(after_summary->>'resultCount') from audit_logs where resource_type='patient_search' order by timestamp desc limit 1`) === '["firstname"]|1')
const n0 = Number(sql(`select count(*) from audit_logs where action='READ'`))
await call('GET', '/clinical/encounters/00000000-0000-4000-8000-000000000000', D)
check('failed read (404) is not logged as a successful READ', Number(sql(`select count(*) from audit_logs where action='READ'`)) === n0)
check('reads were recorded', n0 > before)
report()
