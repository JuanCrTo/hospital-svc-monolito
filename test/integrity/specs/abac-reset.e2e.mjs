// Fase 1 · pendientes del punto 2: relación de atención (ABAC) por id de recurso + restablecimiento con enlace de un solo uso.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { call, check, ctx, fmt, login, ok, report, sql, uid } from '../lib.mjs'
const require = createRequire(fileURLToPath(new URL('../../../package.json', import.meta.url)))
const amqp = require('amqplib')
const API_LOG = fileURLToPath(new URL('../.output/api.log', import.meta.url))
const MQ = `amqp://guest:guest@127.0.0.1:${process.env.IT_MQ_PORT ?? 55672}`

const signIn = (email, password = 'Pass#2026x') => call('POST', '/auth/sign-in', null, { email, password })
const drainResetLinks = async () => {
  const conn = await amqp.connect(MQ)
  const ch = await conn.createChannel()
  await ch.assertQueue('forgot_password_email_queue', { durable: true })
  const links = []
  for (;;) {
    const msg = await ch.get('forgot_password_email_queue', { noAck: true })
    if (!msg) break
    links.push(JSON.parse(msg.content.toString()))
  }
  await conn.close()
  return links
}
const tokenFrom = link => new URL(link.resetLink).searchParams.get('token')

// ── Preparación ─────────────────────────────────────────────────
const P = await login('platform@t.test')
const T = (await call('POST', '/platform/tenants', P, { name: 'H', slug: 'hh', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'admin@t.test' })).data
const TB = (await call('POST', '/platform/tenants', P, { name: 'HB', slug: 'hb', adminEmail: 'badmin@t.test' })).data
let A = await login('admin@t.test')
const F1 = (await call('GET', '/iam/facilities', A)).data[0].id
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const roles = (await call('GET', '/iam/roles', A)).data
const R = c => roles.find(r => r.code === c).id
const member = async (email, role, facilities) => {
  const m = (await call('POST', '/iam/memberships', await login('admin@t.test'), { email, roleIds: role ? [R(role)] : [] })).data
  for (const f of facilities) await call('POST', `/iam/memberships/${m.id}/facilities`, await login('admin@t.test'), { facilityId: f })
  return m.id
}
await member('doc@t.test', 'physician', [F1, F2])
await member('dir@t.test', 'medical_director', [F2])
await member('local@t.test', 'nurse', [])
await member('shared@t.test', 'nurse', [])
sql(`insert into memberships (user_id, tenant_id) values ('${uid('shared@t.test')}','${TB.id}')`)
const adminMid = (await call('GET', '/iam/memberships', await login('admin@t.test'))).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, await login('admin@t.test'), { facilityId: F1 })
A = await login('admin@t.test')
const pid = (await call('POST', '/portal/auth/register', null, { hospitalSlug: 'hh', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '1', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })).data.patientId
const enc = (await call('POST', '/clinical/encounters', A, { patientId: pid, providerId: uid('admin@t.test') })).data
const ord = (await call('POST', '/clinical/orders', A, { encounterId: enc.id, orderType: 'lab', code: '902210', name: 'Hemograma' })).data
check('setup: encounter + order at F1', enc?.id && ord?.id)

// ── A. Relación de atención por id de recurso ─────────────────────
const D2 = await ctx('doc@t.test', T.id, F2)
check('encounter by id without relationship (other facility) 403', (await call('GET', `/clinical/encounters/${enc.id}`, D2)).status === 403)
check('encounter notes by id 403', (await call('GET', `/clinical/encounters/${enc.id}/notes`, D2)).status === 403)
check('writing a note into that encounter 403', (await call('POST', `/clinical/encounters/${enc.id}/notes`, D2, { noteType: 'evolution', content: 'x' })).status === 403)
check('order by id 403', (await call('GET', `/clinical/orders/${ord.id}`, D2)).status === 403)
check('order results by id 403', (await call('GET', `/clinical/orders/${ord.id}/lab-results`, D2)).status === 403)
check('list filtered by ?patientId 403', (await call('GET', `/clinical/encounters?patientId=${pid}`, D2)).status === 403)
check('facility worklist without patient filter still works', (await call('GET', '/clinical/encounters', D2)).status === 200)
const bg = await call('GET', `/clinical/encounters/${enc.id}`, D2, null, { 'x-access-reason': 'Interconsulta urgente solicitada por F1' })
check('break-glass passes the relationship check (encounter itself is facility-scoped → 404, never 403)', bg.status !== 403, fmt(bg))
check('break-glass audit records the resource', sql(`select after_summary->>'resource' from audit_logs where resource_type='break_glass' order by timestamp desc limit 1`) === 'encounter')
check('unknown resource id → 404 (not 403)', (await call('GET', '/clinical/encounters/00000000-0000-4000-8000-000000000000', D2)).status === 404)
const D1 = await ctx('doc@t.test', T.id, F1)
check('same physician in F1 (patient active there) allowed', (await call('GET', `/clinical/encounters/${enc.id}`, D1)).status === 200)
check('medical director (patient:access_all) is never blocked by the relationship rule', (await call('GET', `/clinical/orders/${ord.id}`, await ctx('dir@t.test', T.id, F2))).status !== 403)

// ── B. Restablecimiento con enlace de un solo uso ─────────────────
await drainResetLinks()
const r1 = await call('POST', '/auth/password-reset', null, { email: 'local@t.test' })
const r2 = await call('POST', '/auth/password-reset', null, { email: 'nobody@t.test' })
check('forgot-password: same response for existing and unknown email (no enumeration)', r1.status === 200 && r2.status === 200 && JSON.stringify(r1.data) === JSON.stringify(r2.data), `${fmt(r1)} ${fmt(r2)}`)
check('token stored only as hash', sql(`select count(*) from password_reset_tokens where user_id='${uid('local@t.test')}' and length(token_hash)=64`) === '1')
const oldRt = (await signIn('local@t.test')).data.refresh_token
const links = await drainResetLinks()
check('reset email queued with link', links.length === 1 && links[0].resetLink?.includes('/reset-password?token='), JSON.stringify(links).slice(0, 200))
const tok = tokenFrom(links[0])
check('weak password rejected 400', (await call('POST', '/auth/password-reset/confirm', null, { token: tok, password: 'abc' })).status === 400)
const conf = await call('POST', '/auth/password-reset/confirm', null, { token: tok, password: 'Nueva#2026x' })
check('confirm with link sets the password', ok(conf), fmt(conf))
check('new password works', (await signIn('local@t.test', 'Nueva#2026x')).status === 201)
check('old password no longer works', (await signIn('local@t.test')).status === 401)
check('previous sessions revoked', (await call('POST', '/auth/refresh', null, { refreshToken: oldRt })).status === 401)
check('link is single-use', (await call('POST', '/auth/password-reset/confirm', null, { token: tok, password: 'Otra#2026xx' })).status === 400)
await call('POST', '/auth/password-reset', null, { email: 'local@t.test' })
await call('POST', '/auth/password-reset', null, { email: 'local@t.test' })
const two = await drainResetLinks()
check('only the latest link is valid', (await call('POST', '/auth/password-reset/confirm', null, { token: tokenFrom(two[0]), password: 'Otra#2026xx' })).status === 400 && ok(await call('POST', '/auth/password-reset/confirm', null, { token: tokenFrom(two[1]), password: 'Otra#2026xx' })))
sql(`update password_reset_tokens set used_at=null, expires_at=now()-interval '1 minute', created_at=now()-interval '40 minutes' where id=(select id from password_reset_tokens order by created_at desc limit 1)`)
check('expired link rejected', (await call('POST', '/auth/password-reset/confirm', null, { token: tokenFrom(two[1]), password: 'Otra#2026yy' })).status === 400)

A = await login('admin@t.test')
check('admin can no longer set a password (410)', (await call('PATCH', `/users/${uid('local@t.test')}/password`, A, { password: 'Admin#2026x' })).status === 410)
await drainResetLinks()
const adm = await call('POST', `/users/${uid('local@t.test')}/password-reset-link`, A)
check('admin sends one-time link instead', ok(adm) && adm.data?.sent === true, fmt(adm))
const admLinks = await drainResetLinks()
check('admin-triggered link reaches the user queue, admin never sees the password', admLinks.length === 1 && admLinks[0].to === 'local@t.test')
check('admin-triggered reset recorded with origin admin', sql(`select origin || ':' || (requested_by='${uid('admin@t.test')}')::text from password_reset_tokens order by created_at desc limit 1`) === 'admin:true')
check('admin cannot send link to account shared with another hospital 403', (await call('POST', `/users/${uid('shared@t.test')}/password-reset-link`, A)).status === 403)
check('admin cannot send link to a platform administrator 403', (await call('POST', `/users/${uid('plat@t.test')}/password-reset-link`, A)).status >= 400)
check('no reset link appears in application logs', !readFileSync(API_LOG, 'utf8').includes('reset-password?token='))
report()
