// Portal: documentos agrupados por atención y aviso al paciente cuando el hospital le carga uno.
import { BASE, call, check, fmt, newEncounter, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('pd', 'admin@t.test', [['doc@t.test', ['physician']]])
const DOC = A.tokens['doc@t.test']
const spec = (await call('POST', '/directory/specialties', A.tokens.admin, { code: 'MG', name: 'Medicina general' })).data?.id
await call('POST', '/directory/providers', A.tokens.admin, { userId: uid('doc@t.test'), displayName: 'Dra. Documentos', professionalTitle: 'Medicina general', acceptsOnlineBooking: false, specialtyIds: [spec] })

const reg = (email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: 'pd', email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const pid = (await reg('pac@t.test', '7101')).data?.patientId
const pid2 = (await reg('pac2@t.test', '7102')).data?.patientId
const signIn = async e => (await call('POST', '/auth/sign-in', null, { email: e, password: 'Paciente#2026' })).data?.access_token
const PT = await signIn('pac@t.test')
const PT2 = await signIn('pac2@t.test')
check('setup: dos pacientes del portal', !!pid && !!pid2 && !!PT && !!PT2)

const enc = (await call('POST', '/clinical/encounters', DOC, { patientId: pid, providerId: uid('doc@t.test'), reason: 'Control de hipertensión' })).data?.id
await new Promise(r => setTimeout(r, 50))
const enc2 = await newEncounter(DOC, pid, 'doc@t.test')
const encOther = await newEncounter(DOC, pid2, 'doc@t.test')
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')

async function upload(url, token, fields) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, v)
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'doc.pdf')
  const res = await fetch(`${BASE}${url}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, data: json?.data, message: json?.message }
}
const staffUp = (patientId, fields) => upload(`/patients/${patientId}/documents`, DOC, fields)
const notifCount = (patientId, extra = '') => Number(sql(`select count(*) from notifications where patient_id='${patientId}' and type='document' ${extra}`))

// 1. Notificación al subir el personal
const c1 = await staffUp(pid, { category: 'consent', title: 'Consentimiento firmado', encounterId: enc })
const e1 = await staffUp(pid, { category: 'discharge_summary', title: 'Epicrisis', encounterId: enc })
const d2 = await staffUp(pid, { category: 'disability_certificate', title: 'Incapacidad', encounterId: enc2 })
const g1 = await staffUp(pid, { category: 'medical_report', title: 'Informe sin atención' })
const o1 = await staffUp(pid2, { category: 'consent', title: 'Consentimiento ajeno', encounterId: encOther })
check('setup: el personal sube 5 documentos', [c1, e1, d2, g1, o1].every(r => r.status === 201), [c1, e1, d2, g1, o1].map(fmt).join(' | '))
check('cada carga del personal crea una notificación para el paciente', notifCount(pid) === 4 && notifCount(pid2) === 1, `${notifCount(pid)} ${notifCount(pid2)}`)
check('la notificación apunta al documento y al portal', notifCount(pid, `and resource_type='patient_document' and resource_id='${c1.data?.id}' and link='/portal/documents'`) === 1)
const inbox = await call('GET', '/portal/notifications?type=document', PT)
check('el paciente ve el aviso en su bandeja del portal', ok(inbox) && inbox.data.items.length === 4 && inbox.data.items.some(n => n.title === 'Nuevo documento disponible' && n.body.includes('Epicrisis')), fmt(inbox))
const inbox2 = await call('GET', '/portal/notifications?type=document', PT2)
check('el otro paciente solo ve su propio aviso', ok(inbox2) && inbox2.data.items.length === 1 && !inbox2.data.items.some(n => n.body.includes('Epicrisis')), fmt(inbox2))

// 2. Lo que sube el propio paciente no genera aviso
const own = await upload('/portal/documents', PT, { category: 'identity', title: 'Mi cédula' })
check('el paciente sube su propio documento → 201', own.status === 201 && own.data.source === 'patient', fmt(own))
check('lo cargado por el propio paciente no genera notificación', notifCount(pid) === 4 && notifCount(pid, `and resource_id='${own.data?.id}'`) === 0)

// 3. Paciente sin cuenta del portal: la carga no falla
const A2tok = A.tokens.admin
const noPortal = (await call('POST', '/patients', A2tok, { identificationType: 'cedula', identification: '7199', firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data?.id
await newEncounter(DOC, noPortal, 'doc@t.test')
const np = await staffUp(noPortal, { category: 'medical_report', title: 'Sin portal' })
check('paciente sin cuenta del portal: la carga funciona y no hay notificación', np.status === 201 && notifCount(noPortal) === 0, fmt(np))

// 4. Agrupación por atención
const docs = await call('GET', '/portal/documents', PT)
check('el portal lista los documentos con su encounterId', ok(docs) && docs.data.length === 5 && docs.data.filter(d => d.encounterId === enc).length === 2 && docs.data.filter(d => d.encounterId === null).length === 2, fmt(docs))
const groups = await call('GET', '/portal/document-encounters', PT)
const gEnc = groups.data?.find(g => g.id === enc)
check('atenciones con documentos: exactamente las dos del paciente', ok(groups) && groups.data.length === 2 && groups.data.every(g => [enc, enc2].includes(g.id)), fmt(groups))
check('cada atención trae fecha, profesional, motivo y cantidad', !!gEnc && !!gEnc.openedAt && gEnc.providerName === 'Dra. Documentos' && gEnc.reason === 'Control de hipertensión' && gEnc.documentCount === 2 && gEnc.facilityName === 'F1', JSON.stringify(gEnc))
check('las atenciones vienen de la más reciente a la más antigua', groups.data?.[0]?.id === enc2, JSON.stringify(groups.data?.map(g => g.id)))

// 5. Aislamiento
const groups2 = await call('GET', '/portal/document-encounters', PT2)
check('el otro paciente solo ve su atención', ok(groups2) && groups2.data.length === 1 && groups2.data[0].id === encOther, fmt(groups2))
const docs2 = await call('GET', '/portal/documents', PT2)
check('el otro paciente no ve documentos ajenos', ok(docs2) && docs2.data.every(d => d.patientId === pid2) && !docs2.data.some(d => d.encounterId === enc), fmt(docs2))
check('el personal no usa el endpoint del portal → 401/403', [401, 403].includes((await call('GET', '/portal/document-encounters', DOC)).status))
check('sin sesión → 401', (await call('GET', '/portal/document-encounters', null)).status === 401)

// 6. Documentos anulados no cuentan
const v = await call('POST', `/patients/${pid}/documents/${d2.data.id}/void`, DOC, { reason: 'Se cargó por error' })
check('setup: anular el único documento de la segunda atención', v.status === 204, fmt(v))
const after = await call('GET', '/portal/document-encounters', PT)
check('una atención sin documentos visibles desaparece', ok(after) && after.data.length === 1 && after.data[0].id === enc, fmt(after))

// 7. Auditoría de lectura
check('la consulta de atenciones queda auditada como lectura del portal', Number(sql(`select count(*) from audit_logs where action='READ' and resource_type='encounter' and after_summary->>'via'='portal' and after_summary->>'patientId'='${pid}'`)) >= 2)

report()
