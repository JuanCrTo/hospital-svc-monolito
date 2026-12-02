// Reenviar invitación desde Empleados: POST /iam/memberships/:id/resend-invitation.
import http from 'node:http'
import { call, check, fmt, login, ok, report, setupTenant, sql } from '../lib.mjs'

// Mailgun falso: guarda destinatario y enlace de cada correo (no sale nada a internet).
const mails = []
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const to = /name="to"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? ''
    const token = /accept-invitation\?token=([A-Za-z0-9_\-%]+)/.exec(body)?.[1] ?? null
    mails.push({ to, token: token && decodeURIComponent(token) })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: '<fake@mg>', message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4993, '127.0.0.1', r))
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 250)) } }
const tokensFor = email => mails.filter(m => m.to === email && m.token).map(m => m.token)

const A = await setupTenant('ra', 'admin@t.test', [['doc@t.test', ['physician']]])
const B = await setupTenant('rb', 'badmin@t.test', [])
const admin = A.tokens.admin
const EMAIL = 'pendiente.staff@t.test'

const inv = await call('POST', '/iam/invitations', admin, { email: EMAIL })
check('invitar empleado nuevo → 201 con invitación', inv.status === 201 && !!inv.data.invitationId, fmt(inv))
const MID = inv.data.membership.id
const inv0 = inv.data.invitationId
const list = await call('GET', '/iam/memberships', admin)
check('la lista de empleados trae accountStatus=inactive (invitación pendiente)', list.data?.find(m => m.id === MID)?.accountStatus === 'inactive', fmt(list))
check('y accountStatus=active para el administrador', list.data?.find(m => m.userEmail === 'admin@t.test')?.accountStatus === 'active')
check('llega el primer correo con enlace', !!(await waitFor(() => tokensFor(EMAIL).length >= 1)), JSON.stringify(mails))
const oldToken = tokensFor(EMAIL)[0]

// Límite: la invitación se acaba de crear → 429
const tooSoon = await call('POST', `/iam/memberships/${MID}/resend-invitation`, admin)
check('reenviar antes de un minuto → 429', tooSoon.status === 429, fmt(tooSoon))
check('el 429 no revoca la vigente', sql(`select revoked_at is null from user_invitations where id='${inv0}'`) === 't')

// Pasado el minuto (se envejece la invitación por SQL)
sql(`update user_invitations set created_at = now() - interval '2 minutes' where id='${inv0}'`)
const r1 = await call('POST', `/iam/memberships/${MID}/resend-invitation`, admin)
check('reenviar a pendiente → 201 con nueva invitación', r1.status === 201 && r1.data.invitationId && r1.data.invitationId !== inv0, fmt(r1))
const hours = (new Date(r1.data?.expiresAt) - Date.now()) / 3600e3
check('la nueva vence en ~72 h', hours > 71.9 && hours <= 72, String(hours))
check('la anterior queda revocada', (await call('GET', `/iam/invitations/${inv0}`, admin)).data?.revoked === true)
check('solo una invitación vigente', sql(`select count(*) from user_invitations i join users u on u.id=i.user_id where u.email='${EMAIL}' and revoked_at is null and accepted_at is null`) === '1')
check('el correo nuevo pasa a «sent»', !!(await waitFor(async () => (await call('GET', `/iam/invitations/${r1.data.invitationId}`, admin)).data?.emailStatus === 'sent')))
check('llega un segundo correo con enlace distinto', !!(await waitFor(() => tokensFor(EMAIL).length >= 2)) && tokensFor(EMAIL)[1] !== oldToken)
const newToken = tokensFor(EMAIL)[1]

// Auditoría
const audit = sql(`select count(*) from audit_logs where resource_type='membership' and resource_id='${MID}' and action='UPDATE' and after_summary->>'invitationResent'='true' and after_summary->>'invitationId'='${r1.data.invitationId}'`)
check('auditoría del reenvío', audit === '1', audit)
check('la auditoría no guarda el token', sql(`select count(*) from audit_logs where resource_id='${MID}' and after_summary::text like '%${newToken.slice(0, 16)}%'`) === '0')

// Seguridad
check('sin permiso membership:write → 403', (await call('POST', `/iam/memberships/${MID}/resend-invitation`, A.tokens['doc@t.test'])).status === 403)
check('otro hospital → 404', (await call('POST', `/iam/memberships/${MID}/resend-invitation`, B.tokens.admin)).status === 404)
check('id inválido → 400', (await call('POST', '/iam/memberships/no-es-uuid/resend-invitation', admin)).status === 400)
const adminMid = list.data.find(m => m.userEmail === 'admin@t.test').id
const act = await call('POST', `/iam/memberships/${adminMid}/resend-invitation`, admin)
check('cuenta activa → 409 «ya activó su cuenta»', act.status === 409 && /activó/.test(JSON.stringify(act.message)), fmt(act))

// Bloqueada → 409
sql(`update user_invitations set created_at = now() - interval '2 minutes' where user_id=(select id from users where email='${EMAIL}')`)
sql(`update users set status='locked' where email='${EMAIL}'`)
const lk = await call('POST', `/iam/memberships/${MID}/resend-invitation`, admin)
check('cuenta bloqueada → 409', lk.status === 409, fmt(lk))
sql(`update users set status='inactive' where email='${EMAIL}'`)

// Enlaces: el viejo no sirve, el nuevo sí
const accOld = await call('POST', '/auth/accept-invitation', null, { token: oldToken, password: 'Pass#2026x' })
check('el enlace viejo ya no sirve', accOld.status === 400, fmt(accOld))
const accNew = await call('POST', '/auth/accept-invitation', null, { token: newToken, password: 'Pass#2026x' })
check('el enlace nuevo activa la cuenta', ok(accNew), fmt(accNew))
check('el empleado ya puede entrar', !!(await login(EMAIL)))
const after = await call('POST', `/iam/memberships/${MID}/resend-invitation`, admin)
check('tras activar, reenviar → 409', after.status === 409, fmt(after))
check('y la lista ya no lo marca pendiente', (await call('GET', `/iam/memberships/${MID}`, admin)).data?.accountStatus === 'active')

fake.close()
report()
