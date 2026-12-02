// Plataforma: asignar administrador de hospital a un correo sin cuenta (se crea pendiente y se invita por correo).
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { call, check, fmt, login, ok, report, sql } from '../lib.mjs'
const require = createRequire(fileURLToPath(new URL('../../../package.json', import.meta.url)))
const amqp = require('amqplib')

const MQ = `amqp://guest:guest@127.0.0.1:${process.env.IT_MQ_PORT ?? 55672}`
const QUEUE = 'invitation_email_queue'

/** Último enlace de invitación encolado para `email` (el consumidor de correo está apagado en las pruebas). */
async function inviteToken(email) {
  const conn = await amqp.connect(MQ)
  const ch = await conn.createChannel()
  let token = null
  for (;;) {
    const msg = await ch.get(QUEUE, { noAck: true })
    if (!msg) break
    const data = JSON.parse(msg.content.toString())
    if (data.to === email) token = new URL(data.inviteLink).searchParams.get('token')
  }
  await conn.close()
  return token
}

const P = await login('platform@t.test')
const NEW1 = 'nuevo.admin1@t.test'
const NEW2 = 'nuevo.admin2@t.test'

// 1. Alta de hospital con un administrador que no tiene cuenta
const created = await call('POST', '/platform/tenants', P, { name: 'INV', slug: 'inv', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: NEW1 })
check('alta de hospital con admin sin cuenta → 201', created.status === 201, fmt(created))
const T = created.data.id
check('la cuenta se crea inactiva', sql(`select status from users where email='${NEW1}'`) === 'inactive')
check('queda con el rol tenant_admin', sql(`select count(*) from membership_roles mr join memberships m on m.id=mr.membership_id join roles r on r.id=mr.role_id join users u on u.id=m.user_id where u.email='${NEW1}' and r.code='tenant_admin' and m.tenant_id='${T}'`) === '1')
check('hay una invitación vigente', sql(`select count(*) from user_invitations i join users u on u.id=i.user_id where u.email='${NEW1}' and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()`) === '1')
check('la invitación registra al administrador de plataforma', sql(`select count(*) from user_invitations i join users u on u.id=i.user_id where u.email='${NEW1}' and i.created_by=(select id from users where email='platform@t.test')`) === '1')
check('una cuenta pendiente no puede iniciar sesión', (await call('POST', '/auth/sign-in', null, { email: NEW1, password: 'Pass#2026x' })).status === 401)

// 2. Asignar administrador a un correo sin cuenta en un hospital existente
const g2 = await call('POST', `/platform/tenants/${T}/admins`, P, { email: NEW2 })
check('asignar admin sin cuenta → 200 con invitación', g2.status === 200 && g2.data.invitationSent === true && !!g2.data.invitationExpiresAt, fmt(g2))
const ttlH = (new Date(g2.data.invitationExpiresAt) - Date.now()) / 3600e3
check('la invitación vence en ~72 h', ttlH > 71 && ttlH <= 72, String(ttlH))
check('la respuesta no expone el token', !JSON.stringify(g2.data).includes('token'))

// 3. Reenviar a una cuenta pendiente revoca la invitación anterior
const again = await call('POST', `/platform/tenants/${T}/admins`, P, { email: NEW1 })
check('reasignar a cuenta pendiente reenvía la invitación', again.data?.invitationSent === true, fmt(again))
check('solo queda una invitación vigente', sql(`select count(*) from user_invitations i join users u on u.id=i.user_id where u.email='${NEW1}' and i.accepted_at is null and i.revoked_at is null`) === '1')
check('la anterior queda revocada', sql(`select count(*) from user_invitations i join users u on u.id=i.user_id where u.email='${NEW1}' and i.revoked_at is not null`) === '1')

// 4. Usuario existente y activo: sin invitación
const g3 = await call('POST', `/platform/tenants/${T}/admins`, P, { email: 'admin@t.test' })
check('admin con cuenta activa → sin invitación', g3.status === 200 && g3.data.invitationSent === false && g3.data.invitationExpiresAt === null, fmt(g3))

// 5. La persona acepta y entra como administradora
const token = await inviteToken(NEW2)
check('el correo de invitación quedó en la cola con su enlace', !!token)
const acc = await call('POST', '/auth/accept-invitation', null, { token, password: 'Pass#2026x' })
check('aceptar la invitación → 200', acc.status === 200, fmt(acc))
check('la cuenta queda activa', sql(`select status from users where email='${NEW2}'`) === 'active')
const signIn = await call('POST', '/auth/sign-in', null, { email: NEW2, password: 'Pass#2026x' })
check('inicia sesión en el hospital', ok(signIn) && signIn.data.context?.tenantId === T, fmt(signIn))
const perms = await call('GET', '/iam/me/permissions', signIn.data?.access_token)
check('tiene permisos de administrador', ok(perms) && perms.data.permissions.includes('membership:write') && perms.data.permissions.includes('role:write'), fmt(perms))
check('el enlace es de un solo uso', (await call('POST', '/auth/accept-invitation', null, { token, password: 'Pass#2026x' })).status === 400)
const g4 = await call('POST', `/platform/tenants/${T}/admins`, P, { email: NEW2 })
check('ya activa: reasignar no envía otra invitación', g4.data?.invitationSent === false, fmt(g4))

// 6. Controles
check('un usuario normal no puede asignar administradores', (await call('POST', `/platform/tenants/${T}/admins`, signIn.data.access_token, { email: 'x@t.test' })).status === 403)
check('correo inválido → 400', (await call('POST', `/platform/tenants/${T}/admins`, P, { email: 'no-es-correo' })).status === 400)
check('hospital inexistente → 404 y no crea la cuenta', (await call('POST', '/platform/tenants/00000000-0000-4000-8000-000000000000/admins', P, { email: 'fantasma@t.test' })).status === 404 && sql(`select count(*) from users where email='fantasma@t.test'`) === '0')
check('queda en la bitácora con userCreated', sql(`select count(*) from audit_logs where tenant_id='${T}' and resource_type='membership' and after_summary->>'userCreated'='true'`) === '2')

report()
