// Correo de bienvenida: plantilla `welcome` con el nombre y el enlace de inicio de sesión según quién lo recibe
// (paciente del portal → /portal/login; personal → /login). Usa un Mailgun falso; no sale ningún correo real.
import http from 'node:http'
import { call, check, fmt, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const FRONT = 'http://front.prueba.test'
// Mailgun falso: guarda los campos del formulario multipart de cada envío.
const sent = []
const fake = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => (body += c))
  req.on('end', () => {
    const fields = {}
    for (const m of body.matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) fields[m[1]] = m[2]
    let vars = {}
    try { vars = JSON.parse(fields['h:X-Mailgun-Variables'] ?? fields['t:variables'] ?? '{}') } catch { /* sin variables */ }
    sent.push({ to: fields.to, template: fields.template, vars })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: '<fake@mg>', message: 'Queued. Thank you.' }))
  })
})
await new Promise(r => fake.listen(4995, '127.0.0.1', r))
const waitFor = async (fn, ms = 10000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 250)) } }
const welcomeTo = to => waitFor(() => sent.find(s => s.to === to && s.template === 'welcome'))

const A = await setupTenant('wm', 'admin@t.test', [])

// 1. Paciente que se registra en el portal
const reg = await call('POST', '/portal/auth/register', null, { hospitalSlug: 'wm', email: 'pac.welcome@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '9501', firstname: 'Lucía', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
check('registro en el portal → 201', ok(reg), fmt(reg))
const p = await welcomeTo('pac.welcome@t.test')
check('el paciente recibe la plantilla welcome', !!p, JSON.stringify(sent))
check('firstname del paciente es su nombre', p?.vars.firstname === 'Lucía', JSON.stringify(p?.vars))
check('loginUrl del paciente → /portal/login', p?.vars.loginUrl === `${FRONT}/portal/login`, JSON.stringify(p?.vars))

// 2. Empleado con cuenta activa agregado al hospital SIN ficha de empleado → respaldo «Usuario»
const roles = (await call('GET', '/iam/roles', A.tokens.admin)).data
const add = await call('POST', '/iam/invitations', A.tokens.admin, { email: 'doc@t.test', roleIds: [roles.find(r => r.code === 'nurse').id] })
check('agregar empleado con cuenta → sin invitación (recibe bienvenida)', ok(add) && add.data.invitationSent === false, fmt(add))
const d = await welcomeTo('doc@t.test')
check('el empleado recibe la plantilla welcome', !!d, JSON.stringify(sent))
check('loginUrl del personal → /login', d?.vars.loginUrl === `${FRONT}/login`, JSON.stringify(d?.vars))
check('personal sin ficha → firstname de respaldo «Usuario»', d?.vars.firstname === 'Usuario', JSON.stringify(d?.vars))

// 3. Empleado con cuenta y ficha de empleado en este hospital (y otra ficha con otro nombre en otro hospital)
const B = await setupTenant('wm2', 'badmin@t.test', [])
const emp = (tenantId, code, first) => sql(`insert into employees (tenant_id, user_id, employee_code, document_type, document_number, first_name, last_name, position_title, contract_type, hire_date, work_schedule) values ('${tenantId}', '${uid('dir@t.test')}', '${code}', 'CC', '${code}', '${first}', 'Pérez', 'Médica', 'termino_indefinido', '2026-01-01', 'tiempo_completo')`)
emp(B.T.id, 'B-1', 'Otra')
emp(A.T.id, 'A-1', 'Carolina Andrea')
const add2 = await call('POST', '/iam/invitations', A.tokens.admin, { email: 'dir@t.test', roleIds: [roles.find(r => r.code === 'nurse').id] })
check('agregar empleado con ficha → sin invitación (recibe bienvenida)', ok(add2) && add2.data.invitationSent === false, fmt(add2))
const e = await welcomeTo('dir@t.test')
check('el empleado con ficha recibe la plantilla welcome', !!e, JSON.stringify(sent))
check('personal con ficha → primer nombre de la ficha del hospital', e?.vars.firstname === 'Carolina', JSON.stringify(e?.vars))
check('loginUrl del personal con ficha → /login', e?.vars.loginUrl === `${FRONT}/login`, JSON.stringify(e?.vars))

// 4. Flujo real: RR. HH. crea la ficha SIN vincular (vincular exige membresía activa) con el correo personal de la cuenta,
//    y luego se da acceso → la bienvenida usa esa ficha. Con dos fichas sin vincular con el mismo correo no se adivina.
const empFree = (tenantId, code, first, email) => sql(`insert into employees (tenant_id, user_id, employee_code, document_type, document_number, first_name, last_name, position_title, contract_type, hire_date, work_schedule, personal_email) values ('${tenantId}', null, '${code}', 'CC', '${code}', '${first}', 'Ruiz', 'Enfermera', 'termino_indefinido', '2026-01-01', 'tiempo_completo', '${email}')`)
empFree(B.T.id, 'B-2', 'Ajena', 'local@t.test')
empFree(A.T.id, 'A-2', 'Valentina Sofía', 'Local@T.test')
const add3 = await call('POST', '/iam/invitations', A.tokens.admin, { email: 'local@t.test', roleIds: [roles.find(r => r.code === 'nurse').id] })
check('agregar empleado con ficha sin vincular → sin invitación (recibe bienvenida)', ok(add3) && add3.data.invitationSent === false, fmt(add3))
const l = await welcomeTo('local@t.test')
check('ficha sin vincular con su correo personal → primer nombre de esa ficha (no la de otro hospital)', l?.vars.firstname === 'Valentina', JSON.stringify(l?.vars))
check('la bienvenida no vincula la ficha', sql(`select count(*) from employees where user_id is not null and employee_code = 'A-2'`) === '0')
empFree(A.T.id, 'A-3', 'Uno', 'shared@t.test')
empFree(A.T.id, 'A-4', 'Dos', 'shared@t.test')
const add4 = await call('POST', '/iam/invitations', A.tokens.admin, { email: 'shared@t.test', roleIds: [roles.find(r => r.code === 'nurse').id] })
check('agregar empleado con dos fichas ambiguas → bienvenida', ok(add4) && add4.data.invitationSent === false, fmt(add4))
const sh = await welcomeTo('shared@t.test')
check('correo personal ambiguo → respaldo «Usuario»', sh?.vars.firstname === 'Usuario', JSON.stringify(sh?.vars))
check('ninguna bienvenida apunta al marcador tuservidor.com', !sent.some(s => /tuservidor/.test(JSON.stringify(s.vars))))

fake.close()
report()
