// Correos al paciente del portal: resultado nuevo (sin datos clínicos), recordatorio de cita (una sola vez, nunca para
// canceladas), confirmación de cita creada/reprogramada/cancelada, preferencia de no recibir correos y aislamiento.
import http from 'node:http'
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

// Mailgun falso: guarda cada correo (destinatario, asunto, plantilla, variables y cuerpo crudo). «rechazado…» → error.
const mails = []
const field = (body, name) => new RegExp(`name="${name.replace(/[:-]/g, m => '\\' + m)}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body)?.[1] ?? ''
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const mail = { to: field(body, 'to'), subject: field(body, 'subject'), template: field(body, 'template'), raw: body }
    try { mail.vars = JSON.parse(field(body, 'h:X-Mailgun-Variables') || '{}') } catch { mail.vars = {} }
    mails.push(mail)
    res.setHeader('content-type', 'application/json')
    if (mail.to.startsWith('rechazado')) { res.statusCode = 400; res.end(JSON.stringify({ message: 'Forbidden recipient' })) }
    else res.end(JSON.stringify({ id: '<fake@mg>', message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4997, '127.0.0.1', r))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await sleep(300) } }
const mailsTo = (to, template) => mails.filter(m => m.to === to && (!template || m.template === template))
const PG = process.env.IT_PG_CONTAINER ?? 'his-it-postgres'
/** Consulta como hospital_app con el contexto RLS de un hospital (devuelve la salida). */
const asTenant = (tenantId, q) => execSync(`docker exec -e PGPASSWORD=app ${PG} psql -h 127.0.0.1 -U hospital_app -d hv -tAc "select set_config('app.tenant_id','${tenantId}',false)" -tAc "${q}"`).toString().trim().split('\n').slice(1).join('\n').trim()

// ── Preparación ──────────────────────────────────────────────────
const A = await setupTenant('pe', 'admin@t.test', [['doc@t.test', ['physician', 'lab_technician']]])
const B = await setupTenant('pf', 'badmin@t.test', [['shared@t.test', ['physician', 'lab_technician']]])
const ADM = A.tokens.admin, DOC = A.tokens['doc@t.test'], DOCB = B.tokens['shared@t.test']
const reg = (slug, email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'Ana', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const portalLogin = async email => (await call('POST', '/auth/sign-in', null, { email, password: 'Paciente#2026' })).data?.access_token
const p1 = (await reg('pe', 'pac1@t.test', '7101')).data?.patientId
const p2 = (await reg('pe', 'pac2@t.test', '7102')).data?.patientId
const p3 = (await reg('pe', 'rechazado.pac@t.test', '7103')).data?.patientId
const pb = (await reg('pf', 'pacb@t.test', '7201')).data?.patientId
const PT1 = await portalLogin('pac1@t.test'), PT2 = await portalLogin('pac2@t.test'), PTB = await portalLogin('pacb@t.test')
check('setup: pacientes del portal en dos hospitales', !!p1 && !!p2 && !!p3 && !!pb && !!PT1 && !!PT2 && !!PTB, `${p1} ${p2} ${p3} ${pb}`)
const noAccount = (await call('POST', '/patients', ADM, { identificationType: 'cedula', identification: '7199', firstname: 'S', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data?.id

// ── Preferencia ──────────────────────────────────────────────────
const pref0 = await call('GET', '/portal/me/email-preferences', PT2)
check('preferencia por defecto: recibir correos', ok(pref0) && pref0.data.emailOptOut === false && pref0.data.updatedAt === null, fmt(pref0))
const pref1 = await call('PUT', '/portal/me/email-preferences', PT2, { emailOptOut: true })
check('el paciente elige no recibir correos → 200', ok(pref1) && pref1.data.emailOptOut === true, fmt(pref1))
check('la preferencia queda auditada', sql(`select count(*) from audit_logs where resource_type='patient_email_preference' and resource_id='${uid('pac2@t.test')}'`) === '1')
check('valor inválido → 400', (await call('PUT', '/portal/me/email-preferences', PT2, { emailOptOut: 'no' })).status === 400)
check('el personal no usa el endpoint del portal (403)', (await call('GET', '/portal/me/email-preferences', DOC)).status === 403)
check('sin sesión → 401', (await call('GET', '/portal/me/email-preferences', null)).status === 401)
check('la preferencia de un paciente no afecta a otro', (await call('GET', '/portal/me/email-preferences', PT1)).data?.emailOptOut === false)

// ── Resultados ───────────────────────────────────────────────────
async function labResult(token, providerEmail, patientId, analyte = { analyteCode: 'HGB', analyteName: 'Hemoglobina', value: '13.5' }) {
  const enc = (await call('POST', '/clinical/encounters', token, { patientId, providerId: uid(providerEmail) })).data?.id
  const ord = (await call('POST', '/clinical/orders', token, { encounterId: enc, orderType: 'lab', code: '902210', name: 'Hemograma' })).data?.id
  const r = await call('POST', `/clinical/orders/${ord}/lab-results`, token, analyte)
  return { ord, r }
}
const res1 = await labResult(DOC, 'doc@t.test', p1)
const res1b = await call('POST', `/clinical/orders/${res1.ord}/lab-results`, DOC, { analyteCode: 'GLU', analyteName: 'Glucosa', value: '250' })
check('setup: dos resultados de la misma orden', ok(res1.r) && ok(res1b), fmt(res1.r))
const resultMail = await waitFor(() => mailsTo('pac1@t.test', 'new-result')[0])
check('llega el correo de resultado nuevo', !!resultMail, JSON.stringify(mails.map(m => [m.to, m.template])))
check('asunto genérico', /resultado nuevo/i.test(resultMail?.subject ?? ''), resultMail?.subject)
check('enlace al portal (laboratorio)', resultMail?.vars?.portalLink === 'http://localhost:3000/portal/lab-results', JSON.stringify(resultMail?.vars))
check('el correo NO lleva datos clínicos (examen, analito, valor, código)', !!resultMail && !/Hemograma|Hemoglobina|Glucosa|HGB|GLU|13\.5|250|902210/.test(resultMail.raw), resultMail?.raw?.slice(0, 300))
check('solo lleva la variable del enlace', JSON.stringify(Object.keys(resultMail?.vars ?? {})) === '["portalLink"]')
const sentState = await waitFor(() => sql(`select status from patient_email_dispatches where kind='new_result' and patient_id='${p1}'`) === 'sent')
check('el envío queda «sent»', !!sentState, sql(`select status from patient_email_dispatches where patient_id='${p1}'`))
const opt = await labResult(DOC, 'doc@t.test', p2)
const rej = await labResult(DOC, 'doc@t.test', p3)
await labResult(DOC, 'doc@t.test', noAccount)
check('preferencia: el aviso queda «skipped» (opt_out)', !!(await waitFor(() => sql(`select status||':'||error from patient_email_dispatches where patient_id='${p2}' and kind='new_result'`) === 'skipped:opt_out')), opt.ord)
check('rechazo del proveedor → «failed» con motivo', !!(await waitFor(() => /^failed:.*Forbidden/.test(sql(`select status||':'||coalesce(error,'') from patient_email_dispatches where patient_id='${p3}'`)))), rej.ord)

// ── Citas ────────────────────────────────────────────────────────
for (let weekday = 0; weekday < 7; weekday++) await call('POST', '/appointments/schedules', ADM, { providerId: uid('doc@t.test'), weekday, startTime: '06:00', endTime: '20:00', slotMinutes: 30 })
// Próximo turno ≥ 90 min (hora de Bogotá, UTC−5 fijo) dentro de 06:00–19:00; siempre a menos de 24 h.
const near = (() => {
  const b = new Date(Math.ceil((Date.now() + 90 * 60e3 - 5 * 3600e3) / 1800e3) * 1800e3)
  if (b.getUTCHours() < 6) b.setUTCHours(7, 0, 0, 0)
  if (b.getUTCHours() >= 19) { b.setUTCDate(b.getUTCDate() + 1); b.setUTCHours(7, 0, 0, 0) }
  return new Date(b.getTime() + 5 * 3600e3)
})()
const plus = (d, min) => new Date(d.getTime() + min * 60e3).toISOString()
const far = new Date(Date.UTC(...new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10).split('-').map((v, i) => (i === 1 ? v - 1 : +v)), 14, 0)) // 09:00 Bogotá
const book = (patientId, startsAt) => call('POST', '/appointments', ADM, { patientId, providerId: uid('doc@t.test'), startsAt, durationMinutes: 30 })
const a1 = await book(p1, near.toISOString())
const a2 = await book(p1, far.toISOString())
const a4 = await book(p2, plus(near, 30))
check('setup: citas agendadas', ok(a1) && ok(a2) && ok(a4), `${fmt(a1)} ${fmt(a2)} ${fmt(a4)}`)
// Cita ya cancelada (directa en BD, sin carrera con el barrido) dentro de la ventana del recordatorio.
const a3 = randomUUID()
sql(`begin; insert into appointments (id, tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by) values ('${a3}','${A.T.id}','${A.F1}','${p1}','${uid('doc@t.test')}','${plus(near, 60)}','${plus(near, 90)}','scheduled','${uid('admin@t.test')}'); update appointments set status='cancelled', cancellation_reason='No puede asistir', canceled_at=now() where id='${a3}'; commit`)
check('setup: cita cancelada', sql(`select status from appointments where id='${a3}'`) === 'cancelled')

const conf1 = await waitFor(() => mails.find(m => m.to === 'pac1@t.test' && m.template === 'appointment-confirmation' && m.vars.heading === 'Tu cita quedó agendada' && m.vars.when?.length))
check('confirmación de cita creada', !!conf1, JSON.stringify(mailsTo('pac1@t.test').map(m => [m.template, m.vars.heading])))
check('la confirmación trae fecha/hora, sede y profesional; nada más', !!conf1 && conf1.vars.facilityName === 'F1' && !!conf1.vars.providerName && JSON.stringify(Object.keys(conf1.vars).sort()) === JSON.stringify(['facilityName', 'heading', 'intro', 'portalLink', 'providerName', 'when']), JSON.stringify(conf1?.vars))
const rem1 = await waitFor(() => mailsTo('pac1@t.test', 'appointment-reminder')[0])
check('recordatorio de la cita próxima', !!rem1 && rem1.vars.portalLink === 'http://localhost:3000/portal/appointments', JSON.stringify(rem1?.vars))
check('cancelada: confirmación de cancelación', !!(await waitFor(() => mails.find(m => m.to === 'pac1@t.test' && m.vars.heading === 'Tu cita fue cancelada'))))
const resch = await call('PATCH', `/appointments/${a2.data.id}/reschedule`, ADM, { startsAt: plus(far, 60) })
check('reprogramar la cita lejana → 200', ok(resch), fmt(resch))
check('confirmación de cita reprogramada', !!(await waitFor(() => mails.find(m => m.to === 'pac1@t.test' && m.vars.heading === 'Tu cita fue reprogramada'))))

await sleep(7000) // varios barridos más
check('un solo recordatorio por cita (correo y registro)', mailsTo('pac1@t.test', 'appointment-reminder').length === 1 && sql(`select count(*) from patient_email_dispatches where kind='appointment_reminder' and resource_id='${a1.data.id}'`) === '1', mailsTo('pac1@t.test', 'appointment-reminder').length)
check('ningún recordatorio para la cita cancelada', sql(`select count(*) from patient_email_dispatches where kind='appointment_reminder' and resource_id='${a3}'`) === '0')
check('ningún recordatorio para la cita fuera de la ventana', sql(`select count(*) from patient_email_dispatches where kind='appointment_reminder' and resource_id='${a2.data.id}'`) === '0')
check('confirmaciones sin duplicados (3 eventos de pac1 + creada de la lejana)', sql(`select count(*) from patient_email_dispatches where kind='appointment_confirmation' and patient_id='${p1}'`) === '4', sql(`select string_agg(event,',') from patient_email_dispatches where kind='appointment_confirmation' and patient_id='${p1}'`))
check('un solo correo de resultado aunque la orden tenga dos analitos', mailsTo('pac1@t.test', 'new-result').length === 1, mailsTo('pac1@t.test', 'new-result').length)
check('preferencia respetada: ningún correo de resultados ni citas a pac2', mails.filter(m => m.to === 'pac2@t.test' && m.template !== 'welcome').length === 0, JSON.stringify(mailsTo('pac2@t.test').map(m => m.template)))
check('pac2: citas registradas como «skipped»', sql(`select count(*) from patient_email_dispatches where patient_id='${p2}' and status<>'skipped'`) === '0' && sql(`select count(*) from patient_email_dispatches where patient_id='${p2}' and kind='appointment_reminder'`) === '1')
check('paciente sin cuenta del portal: ningún envío', sql(`select count(*) from patient_email_dispatches where patient_id='${noAccount}'`) === '0')
check('todo lo enviado a pac1 quedó «sent»', sql(`select count(*) from patient_email_dispatches where patient_id='${p1}' and status<>'sent'`) === '0', sql(`select string_agg(kind||':'||status,',') from patient_email_dispatches where patient_id='${p1}'`))
check('BD: la clave única impide un segundo recordatorio', /uq_patient_email_dispatches_key/.test(sqlErr(`insert into patient_email_dispatches (tenant_id, patient_id, user_id, kind, dedupe_key) select tenant_id, patient_id, user_id, kind, dedupe_key from patient_email_dispatches where kind='appointment_reminder' and resource_id='${a1.data.id}'`)))
check('BD: el registro no guarda la dirección de correo', !/email|address/.test(sql(`select string_agg(column_name,',') from information_schema.columns where table_name='patient_email_dispatches'`)))

// ── Aislamiento ──────────────────────────────────────────────────
await labResult(DOCB, 'shared@t.test', pb)
check('otro hospital: su paciente recibe su aviso', !!(await waitFor(() => mailsTo('pacb@t.test', 'new-result')[0])))
check('cada envío queda en el hospital del paciente', sql(`select count(*) from patient_email_dispatches d join patients p on p.id=d.patient_id where d.tenant_id<>p.tenant_id`) === '0')
check('RLS: el hospital A no ve los envíos del B', asTenant(A.T.id, `select count(*) from patient_email_dispatches where tenant_id='${B.T.id}'`) === '0' && asTenant(B.T.id, `select count(*) from patient_email_dispatches where tenant_id='${B.T.id}'`) !== '0')
check('RLS: el hospital A no ve las preferencias del B', asTenant(B.T.id, `select count(*) from patient_email_preferences`) === '0' && asTenant(A.T.id, `select count(*) from patient_email_preferences`) === '1')
check('la preferencia de pacb es independiente (recibe correos)', (await call('GET', '/portal/me/email-preferences', PTB)).data?.emailOptOut === false)
check('hospital_app no borra envíos', /permission denied/.test(asTenantErr(A.T.id)))
function asTenantErr(t) { try { asTenant(t, 'delete from patient_email_dispatches'); return 'OK' } catch (e) { return e.stderr.toString() } }

fake.close()
report()
