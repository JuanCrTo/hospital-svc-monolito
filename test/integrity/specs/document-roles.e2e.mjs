// Quién sube, anula y lee documentos del paciente: `document:write` (cargar) separado de `document:void` (anular).
import { BASE, call, check, fmt, newEncounter, newPatient, report, setupTenant, sql } from '../lib.mjs'

const ROLES = ['physician', 'admissions', 'head_nurse', 'nurse', 'authorization_officer', 'patient_services', 'billing_clerk', 'claims_auditor', 'medical_director']
// Usuarios precreados por reset.sh → un rol cada uno.
const USER = { physician: 'doc', admissions: 'billing', head_nurse: 'local', nurse: 'shared', authorization_officer: 'claims', patient_services: 'contracts', billing_clerk: 'cartera', claims_auditor: 'auditor', medical_director: 'dir' }
const A = await setupTenant('dr', 'admin@t.test', ROLES.map(r => [`${USER[r]}@t.test`, [r]]))
const T = r => (r === 'tenant_admin' ? A.tokens.admin : A.tokens[`${USER[r]}@t.test`])
const pid = await newPatient(A.tokens.admin)
const enc = await newEncounter(T('physician'), pid, 'doc@t.test')
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')

async function upload(token, fields) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, v)
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'doc.pdf')
  const res = await fetch(`${BASE}/patients/${pid}/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, data: json?.data, message: json?.message }
}
const voidDoc = (token, id) => call('POST', `/patients/${pid}/documents/${id}/void`, token, { reason: 'Se cargó por error en otro paciente' })

// 1. Catálogo y plantillas
check('existe el permiso document:void', sql(`select count(*) from permissions where code='document:void'`) === '1')
const holders = code => sql(`select string_agg(r.code, ',' order by r.code) from roles r join role_permissions rp on rp.role_id=r.id join permissions p on p.id=rp.permission_id where r.tenant_id='${A.T.id}' and p.code='${code}'`).split(',')
const voiders = holders('document:void')
check('document:void: solo médico, admisiones y tenant_admin', JSON.stringify(voiders) === JSON.stringify(['admissions', 'physician', 'tenant_admin']), voiders.join(','))
const writers = holders('document:write')
check('document:write: médico, admisiones, jefe de enfermería, autorizaciones y tenant_admin',
  JSON.stringify(writers) === JSON.stringify(['admissions', 'authorization_officer', 'head_nurse', 'physician', 'tenant_admin']), writers.join(','))

// 2. Subir
const canUpload = ['tenant_admin', 'physician', 'admissions', 'head_nurse', 'authorization_officer']
const uploaded = {}
for (const r of canUpload) {
  const u = await upload(T(r), { category: r === 'head_nurse' ? 'consent' : 'other', title: `Cargado por ${r}`, encounterId: r === 'head_nurse' ? enc : undefined })
  uploaded[r] = u.data?.id
  check(`${r} puede subir → 201`, u.status === 201, fmt(u))
}
for (const r of ['nurse', 'patient_services', 'billing_clerk', 'claims_auditor', 'medical_director']) {
  const u = await upload(T(r), { category: 'other', title: 'x' })
  check(`${r} no puede subir → 403`, u.status === 403, fmt(u))
}

// 3. Leer
for (const r of ['tenant_admin', 'physician', 'admissions', 'head_nurse', 'authorization_officer', 'patient_services', 'billing_clerk', 'claims_auditor', 'medical_director']) {
  const l = await call('GET', `/patients/${pid}/documents`, T(r))
  check(`${r} puede listar → ve los ${canUpload.length} documentos`, l.status === 200 && l.data?.length === canUpload.length, fmt(l))
}
check('nurse no lee documentos → 403', (await call('GET', `/patients/${pid}/documents`, T('nurse'))).status === 403)

// 4. Anular: quien sube no por eso anula
for (const r of ['head_nurse', 'authorization_officer', 'nurse', 'patient_services', 'medical_director']) {
  const v = await voidDoc(T(r), uploaded.head_nurse)
  check(`${r} no puede anular → 403`, v.status === 403, fmt(v))
}
check('la jefe de enfermería no puede anular ni lo que ella misma cargó → 403', (await voidDoc(T('head_nurse'), uploaded.head_nurse)).status === 403)
const vPhys = await voidDoc(T('physician'), uploaded.head_nurse)
check('el médico anula el consentimiento cargado en piso → 204', vPhys.status === 204, fmt(vPhys))
const vAdm = await voidDoc(T('admissions'), uploaded.authorization_officer)
check('admisiones anula el soporte cargado por autorizaciones → 204', vAdm.status === 204, fmt(vAdm))
const vAdmin = await voidDoc(T('tenant_admin'), uploaded.physician)
check('tenant_admin anula → 204', vAdmin.status === 204, fmt(vAdmin))
check('los anulados quedan con motivo y autor', sql(`select count(*) from patient_documents where patient_id='${pid}' and deleted_at is not null and void_reason is not null and deleted_by is not null`) === '3')
const left = await call('GET', `/patients/${pid}/documents`, T('physician'))
check('la lista ya no muestra los anulados', left.data?.length === canUpload.length - 3, fmt(left))

report()
