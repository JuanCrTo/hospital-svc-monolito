// Correo: reintentos con espera ante errores transitorios, cola de muertos ante permanentes o agotados, webhooks de
// Mailgun firmados (rebote → failed + supresión) y no reenviar a direcciones suprimidas.
import http from 'node:http'
import { createHash, createHmac } from 'node:crypto'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { call, check, fmt, login, report, sql } from '../lib.mjs'

// Mailgun falso: «flaky.» falla 2 veces con 503 y luego acepta; «caido.» siempre 503; «rechazado.» 400; el resto acepta.
const calls = {}
let seq = 0
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const to = /name="to"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? ''
    calls[to] = (calls[to] ?? 0) + 1
    res.setHeader('content-type', 'application/json')
    const fail = (code, message) => { res.statusCode = code; res.end(JSON.stringify({ message })) }
    if (to.startsWith('caido.') || (to.startsWith('flaky.') && calls[to] <= 2)) return fail(503, 'Service Unavailable')
    if (to.startsWith('rechazado.')) return fail(400, 'Sandbox subdomains are for test purposes only')
    res.end(JSON.stringify({ id: `<msg-${++seq}.fake@mg.prueba.test>`, message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4996, '127.0.0.1', r))
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 250)) } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const MQ = process.env.IT_MQ_CONTAINER ?? 'his-it-rabbitmq'
const dlq = () => {
  const out = execSync(`docker exec ${MQ} rabbitmqctl list_queues -q name messages`).toString()
  return Number(/^invitation_email_queue\.dlq\s+(\d+)/m.exec(out)?.[1] ?? 0)
}
const status = id => sql(`select email_status || '|' || coalesce(email_error,'') from user_invitations where id='${id}'`)

const P = await login('platform@t.test')
const created = await call('POST', '/platform/tenants', P, { name: 'RW', slug: 'rw', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'ok.admin@t.test' })
check('alta de hospital → 201', created.status === 201, fmt(created))
const T = created.data.id
const invite = async email => (await call('POST', `/platform/tenants/${T}/admins`, P, { email })).data?.invitationId
const dlq0 = dlq()

// 1. 503 dos veces → reintenta con espera y termina «sent» (3 llamadas, 1 sola entrega)
const iFlaky = await invite('flaky.admin@t.test')
check('503 transitorio → termina «sent»', !!(await waitFor(() => status(iFlaky).startsWith('sent|'))), status(iFlaky))
check('el proveedor recibió exactamente 3 intentos', calls['flaky.admin@t.test'] === 3, String(calls['flaky.admin@t.test']))
check('guarda el Message-Id de Mailgun', /^msg-\d+\.fake@mg\.prueba\.test$/.test(sql(`select provider_message_id from user_invitations where id='${iFlaky}'`)))

// 2. 400 → «failed» y DLQ sin reintento
const iBad = await invite('rechazado.admin@t.test')
check('400 → «failed» con motivo', !!(await waitFor(() => status(iBad).startsWith('failed|Sandbox'))), status(iBad))
await sleep(1500)
check('400 → un solo intento (sin reintento)', calls['rechazado.admin@t.test'] === 1, String(calls['rechazado.admin@t.test']))
check('400 → mensaje en la cola de muertos', dlq() === dlq0 + 1, `${dlq()} vs ${dlq0}`)

// 3. Siempre 503 → agota EMAIL_MAX_ATTEMPTS (3) y va a la DLQ
const iDown = await invite('caido.admin@t.test')
check('503 permanente → «failed» al agotar intentos', !!(await waitFor(() => status(iDown).startsWith('failed|Gave up after 3'))), status(iDown))
check('agotado → exactamente 3 intentos', calls['caido.admin@t.test'] === 3, String(calls['caido.admin@t.test']))
check('agotado → mensaje en la cola de muertos', dlq() === dlq0 + 2, `${dlq()} vs ${dlq0}`)

// 4. Webhook de Mailgun firmado: rebote permanente marca la invitación y suprime la dirección
const iBounce = await invite('rebota.admin@t.test')
check('correo a rebota.* aceptado → «sent»', !!(await waitFor(() => status(iBounce).startsWith('sent|'))), status(iBounce))
const msgId = sql(`select provider_message_id from user_invitations where id='${iBounce}'`)
const KEY = 'whkey-prueba'
const signature = (token, ts = Math.floor(Date.now() / 1000)) => ({ timestamp: String(ts), token, signature: createHmac('sha256', KEY).update(ts + token).digest('hex') })
const bounce = { event: 'failed', severity: 'permanent', recipient: 'rebota.admin@t.test', reason: 'bounce',
  message: { headers: { 'message-id': msgId } }, 'delivery-status': { code: 550, description: '5.1.1 The email account does not exist' } }
const hook = body => call('POST', '/webhooks/mailgun', null, body)

const bad = await hook({ signature: { ...signature('tok-bad'), signature: 'f'.repeat(64) }, 'event-data': bounce })
check('firma inválida → 401', bad.status === 401, fmt(bad))
const old = await hook({ signature: signature('tok-old', Math.floor(Date.now() / 1000) - 20 * 60), 'event-data': bounce })
check('repetición vieja (>15 min) → 401', old.status === 401, fmt(old))
check('las rechazadas no cambian nada', status(iBounce).startsWith('sent|') && sql(`select count(*) from email_suppressions`) === '0')
const good = { signature: signature('tok-good'), 'event-data': bounce }
const okHook = await hook(good)
check('firma válida → 200', okHook.status === 200, fmt(okHook))
check('rebote → invitación «failed» con motivo', /^failed\|Bounced: 550 5\.1\.1/.test(status(iBounce)), status(iBounce))
const hash = createHash('sha256').update('rebota.admin@t.test').digest('hex')
check('dirección suprimida (solo su huella, motivo bounce)', sql(`select reason from email_suppressions where email_hash='${hash}'`) === 'bounce')
check('la tabla de supresión no guarda la dirección', !sql(`select string_agg(coalesce(detail,''),'') from email_suppressions`).includes('rebota'))
const replay = await hook(good)
check('el mismo token repetido → 401', replay.status === 401, fmt(replay))
const other = await hook({ signature: signature('tok-del'), 'event-data': { event: 'delivered', recipient: 'ok.admin@t.test' } })
check('evento «delivered» → 200 sin cambios', other.status === 200, fmt(other))

// 5. Correo suprimido no se envía
const before = calls['rebota.admin@t.test']
const iAgain = await invite('rebota.admin@t.test')
check('reinvitar a suprimido → «failed» por supresión', !!(await waitFor(() => status(iAgain).startsWith('failed|Recipient address is suppressed (bounce)'))), status(iAgain))
check('el proveedor no recibió el correo suprimido', calls['rebota.admin@t.test'] === before, `${calls['rebota.admin@t.test']} vs ${before}`)
check('el correo suprimido no va a la DLQ', dlq() === dlq0 + 2, `${dlq()} vs ${dlq0}`)

// 6. Logs sin direcciones en claro del consumidor ni del webhook
const log = readFileSync(`${process.env.OUT_DIR}/api.log`, 'utf8').split('\n').filter(l => /EmailConsumer|MailgunWebhook/.test(l))
check('logs del consumidor/webhook sin direcciones completas', log.length > 0 && !log.some(l => /[a-z]+\.admin@t\.test/.test(l)), log.find(l => /\.admin@/.test(l)))

fake.close()
report()
