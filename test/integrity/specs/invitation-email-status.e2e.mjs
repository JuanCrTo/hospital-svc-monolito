// Invitaciones: el estado del correo (pending → sent / failed) queda registrado y las pantallas pueden consultarlo.
import http from 'node:http'
import { call, check, fmt, login, ok, report, setupTenant, sql } from '../lib.mjs'

// Mailgun falso: acepta todo salvo los correos «rechazado…», que responde con error como lo haría el proveedor.
const sent = []
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const to = /name="to"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? ''
    sent.push(to)
    res.setHeader('content-type', 'application/json')
    if (to.startsWith('rechazado')) {
      res.statusCode = 400
      res.end(JSON.stringify({ message: 'Sandbox subdomains are for test purposes only. Please add your own domain' }))
    } else res.end(JSON.stringify({ id: '<fake@mg>', message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4998, '127.0.0.1', r))
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 250)) } }

const P = await login('platform@t.test')
const created = await call('POST', '/platform/tenants', P, { name: 'EM', slug: 'em', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'ok.admin@t.test' })
check('alta de hospital con administrador nuevo → 201', created.status === 201, fmt(created))
const T = created.data.id
const inv1 = sql(`select i.id from user_invitations i join users u on u.id=i.user_id where u.email='ok.admin@t.test'`)
check('la invitación existe', /^[0-9a-f-]{36}$/.test(inv1))

// 1. Correo aceptado → sent
check('el correo llega al proveedor', !!(await waitFor(() => sent.includes('ok.admin@t.test'))), sent.join())
check('la invitación pasa a «sent»', !!(await waitFor(() => sql(`select email_status from user_invitations where id='${inv1}'`) === 'sent')), sql(`select email_status from user_invitations where id='${inv1}'`))
const st1 = await call('GET', `/platform/tenants/${T}/invitations/${inv1}`, P)
check('plataforma consulta el estado → sent', ok(st1) && st1.data.emailStatus === 'sent' && st1.data.emailError === null, fmt(st1))
check('la consulta no expone el token ni su hash', !/token/i.test(JSON.stringify(st1.data)))

// 2. Correo rechazado → failed con motivo
const g = await call('POST', `/platform/tenants/${T}/admins`, P, { email: 'rechazado.admin@t.test' })
check('asignar admin devuelve el id de la invitación', g.status === 200 && !!g.data.invitationId, fmt(g))
const inv2 = g.data.invitationId
check('la invitación pasa a «failed»', !!(await waitFor(() => sql(`select email_status from user_invitations where id='${inv2}'`) === 'failed')), sql(`select email_status from user_invitations where id='${inv2}'`))
const st2 = await call('GET', `/platform/tenants/${T}/invitations/${inv2}`, P)
check('el estado trae el motivo', ok(st2) && st2.data.emailStatus === 'failed' && /domain|Sandbox/i.test(st2.data.emailError ?? ''), fmt(st2))
check('el motivo no pasa de 300 caracteres', (st2.data?.emailError ?? '').length <= 300)

// 3. Reenviar crea otra invitación y revoca la anterior
const again = await call('POST', `/platform/tenants/${T}/admins`, P, { email: 'rechazado.admin@t.test' })
check('reenviar → otra invitación', again.status === 200 && again.data.invitationId && again.data.invitationId !== inv2, fmt(again))
const old = await call('GET', `/platform/tenants/${T}/invitations/${inv2}`, P)
check('la anterior queda revocada', old.data?.revoked === true, fmt(old))

// 4. Cuenta activa: sin invitación
const act = await call('POST', `/platform/tenants/${T}/admins`, P, { email: 'doc@t.test' })
check('cuenta activa → sin invitación ni id', act.data?.invitationSent === false && act.data?.invitationId === null, fmt(act))
check('el administrador pendiente no puede entrar todavía', !(await login('ok.admin@t.test').catch(() => null)))

// 5. Personal invitado desde un hospital: lo ve su administrador y no otro hospital
const A = await setupTenant('ea', 'admin@t.test', [])
const B = await setupTenant('eb', 'badmin@t.test', [])
const roles = (await call('GET', '/iam/roles', A.tokens.admin)).data
const staff = await call('POST', '/iam/invitations', A.tokens.admin, { email: 'nuevo.staff@t.test', roleIds: [roles.find(r => r.code === 'nurse').id] })
check('invitar personal devuelve el id de la invitación', staff.status === 201 && !!staff.data.invitationId, fmt(staff))
const inv3 = staff.data.invitationId
check('la invitación del personal pasa a «sent»', !!(await waitFor(() => sql(`select email_status from user_invitations where id='${inv3}'`) === 'sent')))
const own = await call('GET', `/iam/invitations/${inv3}`, A.tokens.admin)
check('su administrador la consulta → sent', ok(own) && own.data.emailStatus === 'sent', fmt(own))
const other = await call('GET', `/iam/invitations/${inv3}`, B.tokens.admin)
check('otro hospital no la ve (404)', other.status === 404, fmt(other))
check('un administrador de hospital no usa la ruta de plataforma (403)', (await call('GET', `/platform/tenants/${A.T.id}/invitations/${inv3}`, A.tokens.admin)).status === 403)
check('id con formato inválido → 400', (await call('GET', `/platform/tenants/${T}/invitations/no-es-uuid`, P)).status === 400)

fake.close()
report()
