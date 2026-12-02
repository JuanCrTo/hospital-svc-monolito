// Alta de hospital con administrador: la respuesta trae `adminGrant` (con `invitationId`) para confirmar que el correo salió.
import http from 'node:http'
import { call, check, fmt, login, ok, report, sql } from '../lib.mjs'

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
await new Promise(r => fake.listen(4994, '127.0.0.1', r))
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 250)) } }
const status = async (T, id) => (await call('GET', `/platform/tenants/${T}/invitations/${id}`, P)).data

const P = await login('platform@t.test')

// 1. Administrador nuevo, correo aceptado → invitationId y estado «sent»
const a = await call('POST', '/platform/tenants', P, { name: 'CA', slug: 'ca', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'nuevo.admin@t.test' })
check('alta con admin nuevo → 201', a.status === 201, fmt(a))
check('los campos del hospital siguen igual', a.data?.id && a.data.name === 'CA' && a.data.slug === 'ca' && a.data.status === 'active', fmt(a))
const ga = a.data?.adminGrant
check('adminGrant trae la invitación', ga?.invitationSent === true && /^[0-9a-f-]{36}$/.test(ga.invitationId ?? '') && !!ga.invitationExpiresAt && ga.tenantId === a.data.id, fmt(a))
check('el invitationId es el de la base', sql(`select i.id from user_invitations i join users u on u.id=i.user_id where u.email='nuevo.admin@t.test'`) === ga?.invitationId)
check('la respuesta no expone el token', !/token/i.test(JSON.stringify(a.data)))
check('el correo llega al proveedor', !!(await waitFor(() => sent.includes('nuevo.admin@t.test'))), sent.join())
check('estado consultado → sent', !!(await waitFor(async () => (await status(a.data.id, ga.invitationId))?.emailStatus === 'sent')))

// 2. Administrador rechazado por el proveedor → «failed» con motivo
const b = await call('POST', '/platform/tenants', P, { name: 'CB', slug: 'cb', adminEmail: 'rechazado.admin@t.test' })
check('alta con admin rechazado → 201 con invitationId', b.status === 201 && !!b.data?.adminGrant?.invitationId, fmt(b))
const sb = await waitFor(async () => { const s = await status(b.data.id, b.data.adminGrant.invitationId); return s?.emailStatus === 'failed' ? s : null })
check('estado consultado → failed con motivo', !!sb && /domain|Sandbox/i.test(sb.emailError ?? ''), fmt(sb))

// 3. Administrador con cuenta activa → sin invitación
const n = sent.length
const c = await call('POST', '/platform/tenants', P, { name: 'CC', slug: 'cc', adminEmail: 'doc@t.test' })
check('alta con cuenta activa → adminGrant sin invitación', c.status === 201 && c.data?.adminGrant?.invitationSent === false && c.data.adminGrant.invitationId === null && c.data.adminGrant.invitationExpiresAt === null && c.data.adminGrant.permissionCount > 0, fmt(c))
await new Promise(r => setTimeout(r, 1500))
check('no se envía correo a la cuenta activa', !sent.slice(n).includes('doc@t.test'), sent.join())

// 4. Sin administrador → adminGrant null
const d = await call('POST', '/platform/tenants', P, { name: 'CD', slug: 'cd' })
check('alta sin admin → adminGrant null', d.status === 201 && d.data?.adminGrant === null, fmt(d))
check('un hospital creado sigue leyéndose igual', ok(await call('GET', `/platform/tenants/${d.data.id}`, P)))

fake.close()
report()
