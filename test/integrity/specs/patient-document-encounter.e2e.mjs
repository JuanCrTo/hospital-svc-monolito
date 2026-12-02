// Documentos del paciente ligados a un encuentro (consentimiento, incapacidad, epicrisis) cargados por el personal.
import { BASE, call, check, fmt, newEncounter, newPatient, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const A = await setupTenant('pe', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['nurse']]])
const DOC = A.tokens['doc@t.test']
const NURSE = A.tokens['local@t.test']
const pid = await newPatient(A.tokens.admin)
const pid2 = await newPatient(A.tokens.admin)
const enc = await newEncounter(DOC, pid, 'doc@t.test')
const enc2 = await newEncounter(DOC, pid2, 'doc@t.test')
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')

async function upload(token, patientId, fields, name = 'doc.pdf', bytes = pdf, type = 'application/pdf') {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, v)
  fd.append('file', new Blob([bytes], { type }), name)
  const res = await fetch(`${BASE}/patients/${patientId}/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, data: json?.data, message: json?.message }
}
const dl = async (token, patientId, id) => { const r = await fetch(`${BASE}/patients/${patientId}/documents/${id}/download`, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type'), nosniff: r.headers.get('x-content-type-options') } }

// 1. Subir ligado a un encuentro
const c1 = await upload(DOC, pid, { category: 'consent', title: 'Consentimiento firmado', encounterId: enc })
check('el médico sube un consentimiento ligado al encuentro → 201', c1.status === 201 && c1.data.encounterId === enc && c1.data.category === 'consent', fmt(c1))
const e1 = await upload(DOC, pid, { category: 'discharge_summary', title: 'Epicrisis', encounterId: enc })
check('categoría nueva «epicrisis / resumen de alta» → 201', e1.status === 201 && e1.data.category === 'discharge_summary', fmt(e1))
const general = await upload(DOC, pid, { category: 'identity', title: 'Cédula' })
check('sin encuentro sigue funcionando (documento del paciente en general)', general.status === 201 && general.data.encounterId === null, fmt(general))

// 2. Listar por encuentro
const byEnc = await call('GET', `/patients/${pid}/documents?encounterId=${enc}`, DOC)
check('listar por encuentro devuelve solo los suyos', ok(byEnc) && byEnc.data.length === 2 && byEnc.data.every(d => d.encounterId === enc), fmt(byEnc))
const all = await call('GET', `/patients/${pid}/documents`, DOC)
check('sin filtro devuelve todos los del paciente', ok(all) && all.data.length === 3, fmt(all))
check('filtro por encuentro y categoría', (await call('GET', `/patients/${pid}/documents?encounterId=${enc}&category=consent`, DOC)).data?.length === 1)

// 3. Descarga: contenido intacto y cabecera nosniff
const d = await dl(DOC, pid, c1.data.id)
check('la descarga devuelve el mismo archivo', d.status === 200 && d.body.equals(pdf) && d.type === 'application/pdf', `${d.status} ${d.type}`)
check('la descarga lleva X-Content-Type-Options: nosniff', d.nosniff === 'nosniff')

// 4. Validaciones del encuentro
const wrongPatient = await upload(DOC, pid, { category: 'consent', title: 'x', encounterId: enc2 })
check('encuentro de OTRO paciente → 404', wrongPatient.status === 404, fmt(wrongPatient))
const missing = await upload(DOC, pid, { category: 'consent', title: 'x', encounterId: '00000000-0000-4000-8000-000000000000' })
check('encuentro inexistente → 404', missing.status === 404, fmt(missing))
check('encuentro con formato inválido → 400', (await upload(DOC, pid, { category: 'consent', title: 'x', encounterId: 'no-uuid' })).status === 400)
check('categoría inválida → 400', (await upload(DOC, pid, { category: 'virus', title: 'x' })).status === 400)

// 5. Permisos
check('enfermería (sin document:write) no puede subir → 403', (await upload(NURSE, pid, { category: 'consent', title: 'x', encounterId: enc })).status === 403)

// 6. Aislamiento entre hospitales
const B = await setupTenant('pf', 'badmin@t.test', [])
check('otro hospital no lista los documentos → sin resultados o 404', (await call('GET', `/patients/${pid}/documents`, B.tokens.admin)).data?.length === 0 || (await call('GET', `/patients/${pid}/documents`, B.tokens.admin)).status === 404)
const cross = await upload(B.tokens.admin, pid, { category: 'consent', title: 'x', encounterId: enc })
check('otro hospital no puede subir a ese paciente → 404', cross.status === 404, fmt(cross))
check('otro hospital no descarga el documento', [403, 404].includes((await dl(B.tokens.admin, pid, c1.data.id)).status))

// 7. El paciente del portal no puede ligar documentos a un encuentro (se ignora el campo)
check('la base guarda el encuentro solo en lo cargado por el personal', sql(`select count(*) from patient_documents where encounter_id is not null and source<>'staff'`) === '0')
check('la carga quedó en la bitácora con el encuentro', Number(sql(`select count(*) from audit_logs where resource_type='patient_document' and after_summary->>'encounterId'='${enc}'`)) >= 2)

// 8. Anular un documento cargado por error
const extra = await upload(DOC, pid, { category: 'other', title: 'Equivocado', encounterId: enc })
check('setup: documento a anular', extra.status === 201, fmt(extra))
const shortReason = await call('POST', `/patients/${pid}/documents/${extra.data.id}/void`, DOC, { reason: 'no' })
check('anular exige motivo de 5+ caracteres → 400', shortReason.status === 400, fmt(shortReason))
check('enfermería no puede anular → 403', (await call('POST', `/patients/${pid}/documents/${extra.data.id}/void`, NURSE, { reason: 'Se cargó por error' })).status === 403)
check('otro hospital no puede anular → 404', (await call('POST', `/patients/${pid}/documents/${extra.data.id}/void`, B.tokens.admin, { reason: 'Se cargó por error' })).status === 404)
const v = await call('POST', `/patients/${pid}/documents/${extra.data.id}/void`, DOC, { reason: 'Se cargó en el encuentro equivocado' })
check('el médico anula con motivo → 204', v.status === 204, fmt(v))
check('ya no aparece en la lista del encuentro', !(await call('GET', `/patients/${pid}/documents?encounterId=${enc}`, DOC)).data.some(d => d.id === extra.data.id))
check('ya no se puede descargar', (await dl(DOC, pid, extra.data.id)).status === 404)
check('anular dos veces → 404', (await call('POST', `/patients/${pid}/documents/${extra.data.id}/void`, DOC, { reason: 'Otra vez por error' })).status === 404)
check('el registro se conserva con quién, cuándo y por qué', sql(`select (deleted_at is not null)::text||'|'||(deleted_by=(select id from users where email='doc@t.test'))::text||'|'||void_reason from patient_documents where id='${extra.data.id}'`) === 'true|true|Se cargó en el encuentro equivocado')
check('la anulación queda en la bitácora con el motivo', sql(`select count(*) from audit_logs where resource_type='patient_document' and resource_id='${extra.data.id}' and action='DELETE' and after_summary->>'reason'='Se cargó en el encuentro equivocado'`) === '1')
check('la base exige quién anuló', /violates check constraint/.test(sqlErr(`update patient_documents set deleted_at=now(), deleted_by=null where id='${c1.data.id}'`)))
// Un consentimiento que respalda un procedimiento no se anula
const proc = (await call('POST', '/clinical/procedures', DOC, { encounterId: enc, patientId: pid, cupsCode: '863101', name: 'Biopsia de piel', procedureType: 'menor', indication: 'Lesión pigmentada', requiresConsent: true })).data
const rc = await call('POST', `/clinical/procedures/${proc?.id}/consent`, DOC, { signed: true, signedBy: 'Paciente', signedAt: new Date().toISOString(), documentId: c1.data.id })
check('setup: el consentimiento respalda un procedimiento', [200, 201].includes(rc.status), fmt(rc))
const blocked = await call('POST', `/patients/${pid}/documents/${c1.data.id}/void`, DOC, { reason: 'Intento de anular el consentimiento' })
check('no se anula el consentimiento de un procedimiento → 409', blocked.status === 409, fmt(blocked))

report()
