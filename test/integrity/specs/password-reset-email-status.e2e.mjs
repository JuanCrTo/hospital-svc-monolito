// «Olvidé mi contraseña»: el estado del correo (pending → sent / failed con motivo) queda en password_reset_tokens
// para auditoría/soporte interno, y la respuesta pública no cambia (no revela si la cuenta existe ni el estado).
import http from 'node:http'
import { call, check, fmt, report, sql, uid } from '../lib.mjs'

// Mailgun falso: acepta todo salvo «rechazado…» (400 permanente) y «caido…» (503 transitorio, siempre).
const sent = []
let hold = false
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', async () => {
    while (hold) await new Promise(r => setTimeout(r, 100))
    const to = /name="to"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? ''
    sent.push({ to, body })
    res.setHeader('content-type', 'application/json')
    if (to.startsWith('rechazado')) {
      res.statusCode = 400
      res.end(JSON.stringify({ message: 'Sandbox subdomains are for test purposes only. Please add your own domain' }))
    } else if (to.startsWith('caido')) {
      res.statusCode = 503
      res.end(JSON.stringify({ message: 'Service Unavailable' }))
    } else res.end(JSON.stringify({ id: '<reset-ok@mg>', message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4392, '127.0.0.1', r))
const waitFor = async (fn, ms = 10000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 200)) } }
const latest = email => sql(`select id from password_reset_tokens where user_id='${uid(email)}' order by created_at desc limit 1`)
const statusOf = id => sql(`select coalesce(email_status,'NULL') || '|' || coalesce(email_error,'') || '|' || coalesce(provider_message_id,'') || '|' || (email_updated_at is not null)::text from password_reset_tokens where id='${id}'`)

sql(`update users set email='rechazado.local@t.test' where email='cashier@t.test'`)
sql(`update users set email='caido.local@t.test' where email='sec@t.test'`)
const forgot = email => call('POST', '/auth/password-reset', null, { email })

// 1. pending → sent (el proveedor tarda: se ve «pending» mientras tanto)
hold = true
const rOk = await forgot('local@t.test')
const t1 = latest('local@t.test')
check('el token nace con email_status «pending»', /^pending\|\|\|false$/.test(statusOf(t1)), statusOf(t1))
hold = false
check('el token pasa a «sent» con el Message-Id de Mailgun', !!(await waitFor(() => /^sent\|\|reset-ok@mg\|true$/.test(statusOf(t1)))), statusOf(t1))
check('el correo usó la plantilla forgot-password', sent.some(s => s.to === 'local@t.test' && /forgot-password/.test(s.body)))

// 2. Fallo permanente → failed con motivo (sin el enlace ni el token)
const rBad = await forgot('rechazado.local@t.test')
const t2 = latest('rechazado.local@t.test')
check('fallo permanente → «failed» con el motivo del proveedor', !!(await waitFor(() => /^failed\|.*(Sandbox|domain).*\|\|true$/.test(statusOf(t2)))), statusOf(t2))
const err2 = sql(`select email_error from password_reset_tokens where id='${t2}'`)
check('el motivo no pasa de 300 caracteres ni contiene el enlace', err2.length <= 300 && !/token=|reset-password/.test(err2), err2)

// 3. Transitorio agotado (EMAIL_MAX_ATTEMPTS=2) → failed «Gave up…»
await forgot('caido.local@t.test')
const t3 = latest('caido.local@t.test')
check('transitorio agotado → «failed» con «Gave up after 2 attempts»', !!(await waitFor(() => /^failed\|Gave up after 2 attempts/.test(statusOf(t3)))), statusOf(t3))
check('se reintentó (2 llamadas al proveedor)', sent.filter(s => s.to === 'caido.local@t.test').length === 2, String(sent.filter(s => s.to === 'caido.local@t.test').length))

// 4. Respuesta pública idéntica: cuenta enviada, fallida, inexistente
const rNone = await forgot('nadie@t.test')
const same = [rOk, rBad, rNone].every(r => r.status === 200 && JSON.stringify(r.data) === JSON.stringify(rOk.data))
check('misma respuesta pública para enviado, fallido e inexistente', same, [rOk, rBad, rNone].map(fmt).join(' / '))
check('la respuesta solo trae el mensaje genérico (sin estado ni motivo)', JSON.stringify(Object.keys(rBad.data ?? {})) === '["message"]' && !/failed|pending|status|Sandbox|error/i.test(JSON.stringify(rBad.data)), JSON.stringify(rBad.data))
check('la cuenta inexistente no llega al proveedor', !sent.some(s => s.to === 'nadie@t.test'))

// 5. Un token anterior queda invalidado pero su estado se conserva (trazabilidad)
await forgot('local@t.test')
const t4 = latest('local@t.test')
check('nuevo enlace → nuevo token «sent»', t4 !== t1 && !!(await waitFor(() => statusOf(t4).startsWith('sent|'))), statusOf(t4))
check('el token anterior conserva «sent»', statusOf(t1).startsWith('sent|'), statusOf(t1))

fake.close()
report()
