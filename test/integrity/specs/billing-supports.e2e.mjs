// Soportes de facturación (factura, respuesta a glosa, autorización de la aseguradora) ligados a su recurso,
// con el permiso del módulo, sin relación de atención y fuera del portal del paciente.
import { BASE, call, check, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const A = await setupTenant('bs', 'admin@t.test', [
  ['billing@t.test', ['billing_clerk']],
  ['local@t.test', ['authorization_officer']],
  ['claims@t.test', ['claims_auditor']],
  ['cashier@t.test', ['cashier']],
  ['doc@t.test', ['physician']]
])
const BL = A.tokens['billing@t.test']
const AO = A.tokens['local@t.test']
const CA = A.tokens['claims@t.test']
const CASH = A.tokens['cashier@t.test']
const DOC = A.tokens['doc@t.test']
const T = A.T.id

const reg = (email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: 'bs', email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const pid = (await reg('pac@t.test', '8101')).data?.patientId
const pid2 = (await reg('pac2@t.test', '8102')).data?.patientId
const PT = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
check('setup: pacientes del portal', !!pid && !!pid2 && !!PT)

const invoice = async patientId => (await call('POST', '/billing/invoices', BL, { patientId, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: 50000 }] })).data?.id
const inv = await invoice(pid)
const inv2 = await invoice(pid2)
const authz = async patientId => (await call('POST', '/authorizations', AO, { patientId, serviceType: 'imaging', serviceCode: '883210', serviceName: 'Resonancia', justification: 'Dolor lumbar persistente' })).data?.id
const au = await authz(pid)
const au2 = await authz(pid2)
check('setup: facturas y autorizaciones', !!inv && !!inv2 && !!au && !!au2, `${inv} ${inv2} ${au} ${au2}`)

// Glosa sembrada por SQL (el flujo de radicación tiene su propia prueba): se omiten FKs/triggers de la radicación.
const glosa = invoiceId => sql(`set session_replication_role = replica; insert into claim_glosas (tenant_id, filing_id, filing_invoice_id, invoice_id, concept_code, specific_code, amount, payer_observation, notified_at, response_deadline, created_by) values ('${T}', gen_random_uuid(), gen_random_uuid(), '${invoiceId}', 1, '101', 1000, 'Tarifa no pactada', current_date, current_date + 15, (select id from users where email='claims@t.test')) returning id`).match(/[0-9a-f-]{36}/)?.[0]
const gl = glosa(inv)
const gl2 = glosa(inv2)
check('setup: glosas', !!gl && !!gl2, `${gl} ${gl2}`)

const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')
async function upload(token, patientId, fields, path = 'documents/billing-supports') {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, v)
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'soporte.pdf')
  const res = await fetch(`${BASE}/patients/${patientId}/${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-access-reason': 'Prueba de soportes de facturación' }, body: fd })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, data: json?.data, message: json?.message }
}
const sup = (p, q = '') => `/patients/${p}/documents/billing-supports${q}`
const dl = async (token, p, id) => (await fetch(`${BASE}${sup(p, `/${id}/download`)}`, { headers: { authorization: `Bearer ${token}` } })).status

// 1. Subida ligada (sin relación de atención: personal administrativo)
const fi = await upload(BL, pid, { category: 'invoice_support', title: 'Factura FE-1 (PDF)', invoiceId: inv })
check('facturación adjunta el PDF de la factura → 201 ligado a la factura', fi.status === 201 && fi.data.invoiceId === inv && fi.data.category === 'invoice_support', fmt(fi))
const ga = await upload(CA, pid, { category: 'claim_response', title: 'Respuesta glosa', glosaId: gl })
check('auditoría de cuentas adjunta la respuesta a glosa → 201 con glosa y factura', ga.status === 201 && ga.data.glosaId === gl && ga.data.invoiceId === inv, fmt(ga))
const aa = await upload(AO, pid, { category: 'authorization_support', title: 'Autorización EPS', serviceAuthorizationId: au })
check('autorizaciones adjunta la autorización de la aseguradora → 201', aa.status === 201 && aa.data.serviceAuthorizationId === au, fmt(aa))

// 2. Recurso de otro paciente / inexistente / otro hospital → 404
check('factura de OTRO paciente → 404', (await upload(BL, pid, { category: 'invoice_support', title: 'x', invoiceId: inv2 })).status === 404)
check('glosa de OTRO paciente → 404', (await upload(CA, pid, { category: 'claim_response', title: 'x', glosaId: gl2 })).status === 404)
check('autorización de OTRO paciente → 404', (await upload(AO, pid, { category: 'authorization_support', title: 'x', serviceAuthorizationId: au2 })).status === 404)
check('factura inexistente → 404', (await upload(BL, pid, { category: 'invoice_support', title: 'x', invoiceId: '00000000-0000-4000-8000-000000000000' })).status === 404)
const B = await setupTenant('bt', 'badmin@t.test', [])
check('otro hospital no adjunta a esa factura → 404', (await upload(B.tokens.admin, pid, { category: 'invoice_support', title: 'x', invoiceId: inv })).status === 404)
check('otro hospital no lista los soportes', ((r) => r.status === 404 || (ok(r) && r.data.length === 0))(await call('GET', sup(pid, `?invoiceId=${inv}`), B.tokens.admin)))
check('otro hospital no descarga el soporte', [403, 404].includes(await dl(B.tokens.admin, pid, fi.data?.id)))

// 3. Validaciones de categoría y referencia
check('soporte de factura sin invoiceId → 400', (await upload(BL, pid, { category: 'invoice_support', title: 'x' })).status === 400)
check('referencia que no corresponde a la categoría → 400', (await upload(BL, pid, { category: 'invoice_support', title: 'x', invoiceId: inv, serviceAuthorizationId: au })).status === 400)
check('la ruta general no acepta categorías de facturación → 400', (await upload(DOC, pid, { category: 'invoice_support', title: 'x' }, 'documents')).status === 400)
check('la ruta general no acepta invoiceId → 400', (await upload(DOC, pid, { category: 'other', title: 'x', invoiceId: inv }, 'documents')).status === 400)
check('la base exige la referencia según la categoría', /violates check constraint/.test(sqlErr(`update patient_documents set invoice_id=null where id='${fi.data?.id}'`)))

// 4. Permisos de módulo
check('caja (sin document:read) → 403', (await upload(CASH, pid, { category: 'invoice_support', title: 'x', invoiceId: inv })).status === 403)
check('médico (sin billing:write) no adjunta soporte de factura → 403', (await upload(DOC, pid, { category: 'invoice_support', title: 'x', invoiceId: inv })).status === 403)
check('facturación (sin claims:respond) no adjunta respuesta a glosa → 403', (await upload(BL, pid, { category: 'claim_response', title: 'x', glosaId: gl })).status === 403)
check('auditoría de cuentas (sin authorization:write) no adjunta autorización → 403', (await upload(CA, pid, { category: 'authorization_support', title: 'x', serviceAuthorizationId: au })).status === 403)
check('médico (sin billing:read) no descarga un soporte de factura → 403', (await dl(DOC, pid, fi.data?.id)) === 403)
check('facturación descarga su soporte → 200', (await dl(BL, pid, fi.data?.id)) === 200)
check('auditoría de cuentas descarga la respuesta a glosa → 200', (await dl(CA, pid, ga.data?.id)) === 200)

// 5. Filtros
const byInv = await call('GET', sup(pid, `?invoiceId=${inv}`), AO)
check('autorizaciones (billing:read sin claims:read) lista por factura: solo el soporte de factura', ok(byInv) && byInv.data.length === 1 && byInv.data[0].id === fi.data?.id, fmt(byInv))
const byInvCA = await call('GET', sup(pid, `?invoiceId=${inv}`), CA)
check('auditoría de cuentas lista por factura: soporte + respuesta a la glosa', ok(byInvCA) && byInvCA.data.length === 2, fmt(byInvCA))
check('filtro por glosa', (await call('GET', sup(pid, `?glosaId=${gl}`), CA)).data?.map(d => d.id).join() === ga.data?.id)
check('filtro por autorización', (await call('GET', sup(pid, `?serviceAuthorizationId=${au}`), AO)).data?.map(d => d.id).join() === aa.data?.id)
check('filtro por factura + categoría', (await call('GET', sup(pid, `?invoiceId=${inv}&category=claim_response`), CA)).data?.length === 1)
check('sin referencia → 400', (await call('GET', sup(pid), BL)).status === 400)
check('dos referencias → 400', (await call('GET', sup(pid, `?invoiceId=${inv}&serviceAuthorizationId=${au}`), BL)).status === 400)
check('caja no lista soportes → 403', (await call('GET', sup(pid, `?invoiceId=${inv}`), CASH)).status === 403)

// 6. No se mezclan con el expediente ni con el portal
const general = await call('GET', `/patients/${pid}/documents`, DOC, undefined, { 'x-access-reason': 'Revisión de soportes del paciente' })
check('el expediente general del personal no lista soportes de facturación', ok(general) && general.data.every(d => !['invoice_support', 'claim_response', 'authorization_support'].includes(d.category)), fmt(general))
const portal = await call('GET', '/portal/documents', PT)
check('el portal del paciente no lista soportes de facturación', ok(portal) && portal.data.length === 0, fmt(portal))
check('el portal no filtra por categoría de facturación (400)', (await call('GET', '/portal/documents?category=invoice_support', PT)).status === 400)
check('el paciente no puede cargar soportes de facturación (400)', (await (async () => {
  const fd = new FormData(); fd.append('category', 'invoice_support'); fd.append('title', 'x'); fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'a.pdf')
  return (await fetch(`${BASE}/portal/documents`, { method: 'POST', headers: { authorization: `Bearer ${PT}` }, body: fd })).status
})()) === 400)

// 6b. Las rutas generales y del portal no alcanzan un soporte aunque se conozca su id (integración)
const raw = async (token, path, method = 'GET', body) => (await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), 'x-access-reason': 'Revisión de soportes del paciente' }, body: body ? JSON.stringify(body) : undefined })).status
check('el paciente no descarga un soporte por el portal aunque conozca el id (404)', (await raw(PT, `/portal/documents/${aa.data?.id}/download`)) === 404)
check('el paciente no retira un soporte por el portal (404)', [403, 404].includes(await raw(PT, `/portal/documents/${aa.data?.id}`, 'DELETE')))
check('la descarga general del personal no alcanza un soporte (404)', (await raw(DOC, `/patients/${pid}/documents/${aa.data?.id}/download`)) === 404)
check('la anulación general no alcanza un soporte (404)', (await raw(DOC, `/patients/${pid}/documents/${aa.data?.id}/void`, 'POST', { reason: 'Intento por la ruta general' })) === 404)
check('no se avisa al paciente de soportes de facturación', sql(`select count(*) from notifications where resource_type='patient_document' and resource_id in ('${fi.data?.id}','${ga.data?.id}','${aa.data?.id}')`) === '0')

// 7. Anular con el permiso del módulo y bitácora
check('autorizaciones no anula un soporte de factura → 403', (await call('POST', sup(pid, `/${fi.data?.id}/void`), AO, { reason: 'Cargado por error' })).status === 403)
const v = await call('POST', sup(pid, `/${fi.data?.id}/void`), BL, { reason: 'PDF de otra factura' })
check('facturación anula su soporte con motivo → 204', v.status === 204, fmt(v))
check('ya no aparece en la lista de la factura', ((d) => Array.isArray(d) && !d.some(x => x.id === fi.data?.id))((await call('GET', sup(pid, `?invoiceId=${inv}`), BL)).data))
check('la carga quedó en la bitácora con la factura', Number(sql(`select count(*) from audit_logs where resource_type='patient_document' and action='CREATE' and after_summary->>'invoiceId'='${inv}'`)) >= 2)
check('la ruta de soportes no descarga documentos clínicos (404)', await (async () => {
  const c = await upload(DOC, pid, { category: 'other', title: 'Clínico' }, 'documents')
  return c.status === 201 && (await dl(BL, pid, c.data.id)) === 404
})())

report()
