// Portal: «Mi historia clínica» — atenciones cerradas con diagnósticos vigentes, notas de egreso, incapacidades y
// alergias vigentes; sin encuentros abiertos ni notas internas; aislado por paciente y hospital; auditado.
import { BASE, call, check, fmt, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('hc', 'admin@t.test', [['doc@t.test', ['physician']]])
const DOC = A.tokens['doc@t.test']
const spec = (await call('POST', '/directory/specialties', A.tokens.admin, { code: 'MG', name: 'Medicina general' })).data?.id
await call('POST', '/directory/providers', A.tokens.admin, { userId: uid('doc@t.test'), displayName: 'Dra. Historia', professionalTitle: 'Medicina general', acceptsOnlineBooking: false, specialtyIds: [spec] })

const reg = (slug, email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const signIn = async e => (await call('POST', '/auth/sign-in', null, { email: e, password: 'Paciente#2026' })).data?.access_token
const pid = (await reg('hc', 'pac@t.test', '6101')).data?.patientId
const pid2 = (await reg('hc', 'pac2@t.test', '6102')).data?.patientId
const PT = await signIn('pac@t.test')
const PT2 = await signIn('pac2@t.test')
check('setup: dos pacientes del portal', !!pid && !!pid2 && !!PT && !!PT2)

const openEnc = async (patientId, reason, token = DOC, email = 'doc@t.test') => (await call('POST', '/clinical/encounters', token, { patientId, providerId: uid(email), reason })).data?.id
const note = (e, noteType, content, extra = {}, token = DOC) => call('POST', `/clinical/encounters/${e}/notes`, token, { noteType, content, ...extra })
const diag = (e, code, description, diagnosisType, extra = {}, token = DOC) => call('POST', `/clinical/encounters/${e}/diagnoses`, token, { code, description, diagnosisType, ...extra })
const close = (e, token = DOC) => call('PATCH', `/clinical/encounters/${e}/close`, token)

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

// Atención 1 (cerrada): diagnóstico principal + relacionado, uno enmendado, nota de evolución (interna) y egreso enmendado.
const E1 = await openEnc(pid, 'Dolor torácico')
const d1 = await diag(E1, 'I20.9', 'Angina de pecho, no especificada', 'primary')
const d1b = await diag(E1, 'E11.9', 'Diabetes tipo 2 (error)', 'secondary')
const d1c = await diag(E1, 'E11.9', 'Diabetes mellitus tipo 2 sin complicaciones', 'secondary', { amendsDiagnosisId: d1b.data?.id, amendmentReason: 'Se corrige la descripción' })
const nEvo = await note(E1, 'evolution', 'NOTA-INTERNA-EVOLUCION: la hija refiere consumo de alcohol')
const nAdm = await note(E1, 'admission', 'NOTA-INTERNA-INGRESO')
const nDis = await note(E1, 'discharge', 'EGRESO-V1')
const nDis2 = await note(E1, 'discharge', 'EGRESO-V2: control en 15 días', { amendsNoteId: nDis.data?.id, amendmentReason: 'Se agrega control' })
const c1 = await close(E1)
check('setup: atención 1 documentada y cerrada', [d1, d1b, d1c, nEvo, nAdm, nDis, nDis2].every(ok) && ok(c1), [d1, d1b, d1c, nEvo, nAdm, nDis, nDis2, c1].map(fmt).join(' | '))
const inc = await upload(`/patients/${pid}/documents`, DOC, { category: 'disability_certificate', title: 'Incapacidad 3 días', encounterId: E1 })
const epi = await upload(`/patients/${pid}/documents`, DOC, { category: 'discharge_summary', title: 'Epicrisis', encounterId: E1 })
const cons = await upload(`/patients/${pid}/documents`, DOC, { category: 'consent', title: 'Consentimiento', encounterId: E1 })
const incVoid = await upload(`/patients/${pid}/documents`, DOC, { category: 'disability_certificate', title: 'Incapacidad anulada', encounterId: E1 })
await call('POST', `/patients/${pid}/documents/${incVoid.data?.id}/void`, DOC, { reason: 'Se cargó por error' })
check('setup: documentos de la atención 1', [inc, epi, cons, incVoid].every(r => r.status === 201), [inc, epi, cons, incVoid].map(fmt).join(' | '))

// Atención 2 (cerrada, más reciente) y atención 3 (abierta).
await new Promise(r => setTimeout(r, 50))
const E2 = await openEnc(pid, 'Control')
await diag(E2, 'Z00.0', 'Examen médico general', 'primary')
const c2 = await close(E2)
await new Promise(r => setTimeout(r, 50))
const E3 = await openEnc(pid, 'ATENCION-ABIERTA')
await diag(E3, 'R51', 'Cefalea', 'primary')
await note(E3, 'discharge', 'EGRESO-BORRADOR-ABIERTA')
check('setup: atención 2 cerrada y 3 abierta', ok(c2) && !!E3, fmt(c2))

// Alergias: vigente, resuelta, refutada y en error.
const al = (body, patientId = pid) => call('POST', `/patients/${patientId}/allergies`, DOC, { type: 'allergy', category: 'medication', criticality: 'high', ...body })
const a1 = await al({ substance: 'Penicilina', verificationStatus: 'confirmed', manifestations: ['Urticaria'], notes: 'NOTA-INTERNA-ALERGIA' })
const a2 = await al({ substance: 'Látex', category: 'environment', clinicalStatus: 'resolved' })
const a3 = await al({ substance: 'Ibuprofeno', verificationStatus: 'refuted' })
const a4 = await al({ substance: 'Mariscos', category: 'food' })
const a4e = await call('POST', `/patients/${pid}/allergies/${a4.data?.id}/entered-in-error`, DOC, { reason: 'Registrada en el paciente equivocado' })
check('setup: alergias', [a1, a2, a3, a4, a4e].every(ok), [a1, a2, a3, a4, a4e].map(fmt).join(' | '))

// Otro paciente del mismo hospital con su atención cerrada.
const E4 = await openEnc(pid2, 'ATENCION-AJENA')
await diag(E4, 'J00', 'Rinofaringitis', 'primary')
await close(E4)
await al({ substance: 'ALERGIA-AJENA' }, pid2)

// ---- Contenido
const r = await call('GET', '/portal/clinical-history', PT)
check('GET /portal/clinical-history → 200', ok(r), fmt(r))
const h = r.data ?? {}
const ids = (h.encounters ?? []).map(e => e.id)
check('solo atenciones cerradas, más reciente primero', ids.length === 2 && ids[0] === E2 && ids[1] === E1, JSON.stringify(ids))
check('no aparece la atención abierta', !ids.includes(E3) && !JSON.stringify(h).includes('ATENCION-ABIERTA') && !JSON.stringify(h).includes('EGRESO-BORRADOR-ABIERTA'))
const e1 = h.encounters?.find(e => e.id === E1)
check('atención: fecha, sede, profesional, motivo y estado', !!e1?.openedAt && !!e1.closedAt && e1.facilityName === 'F1' && e1.providerName === 'Dra. Historia' && e1.reason === 'Dolor torácico' && e1.status === 'closed', JSON.stringify(e1))
check('diagnósticos: principal primero, relacionado después, solo la versión vigente', e1?.diagnoses?.length === 2 && e1.diagnoses[0].code === 'I20.9' && e1.diagnoses[0].type === 'primary' && e1.diagnoses[1].id === d1c.data?.id && e1.diagnoses[1].description.includes('sin complicaciones'), JSON.stringify(e1?.diagnoses))
check('nota de egreso vigente (sin la versión enmendada)', e1?.dischargeNotes?.length === 1 && e1.dischargeNotes[0].content.startsWith('EGRESO-V2'), JSON.stringify(e1?.dischargeNotes))
check('no aparecen notas de evolución ni de ingreso', !JSON.stringify(h).includes('NOTA-INTERNA'))
check('incapacidad y epicrisis ligadas a la atención (sin anuladas ni otras categorías)', e1?.disabilityCertificates?.length === 1 && e1.disabilityCertificates[0].id === inc.data?.id && e1.dischargeSummaries?.length === 1 && e1.dischargeSummaries[0].id === epi.data?.id && !JSON.stringify(h).includes('Consentimiento'), JSON.stringify(e1))
check('la incapacidad se descarga por la ruta de documentos del portal', (await fetch(`${BASE}/portal/documents/${inc.data?.id}/download`, { headers: { authorization: `Bearer ${PT}` } })).status === 200)
check('alergias vigentes: solo la activa y no refutada/errónea', h.allergies?.length === 1 && h.allergies[0].substance === 'Penicilina' && h.allergies[0].manifestations?.[0] === 'Urticaria' && h.noKnownAllergies === false, JSON.stringify(h.allergies))
check('sin datos internos del personal (notas de alergia, ids de usuario)', !JSON.stringify(h).includes(uid('doc@t.test')) && !JSON.stringify(h).includes('NOTA-INTERNA-ALERGIA'))

// ---- Aislamiento entre pacientes
const r2 = await call('GET', '/portal/clinical-history', PT2)
check('el otro paciente solo ve lo suyo', ok(r2) && r2.data.encounters.length === 1 && r2.data.encounters[0].id === E4 && r2.data.allergies.length === 1 && r2.data.allergies[0].substance === 'ALERGIA-AJENA', fmt(r2))
check('el paciente no ve datos ajenos', !JSON.stringify(h).includes('ATENCION-AJENA') && !JSON.stringify(h).includes('ALERGIA-AJENA'))

// ---- Aislamiento entre hospitales: mismo documento de identidad en otro hospital
const B = await setupTenant('hc2', 'badmin@t.test', [['dir@t.test', ['physician']]])
const DOC2 = B.tokens['dir@t.test']
const pidB = (await reg('hc2', 'pacb@t.test', '6101')).data?.patientId
const PTB = await signIn('pacb@t.test')
const EB = await openEnc(pidB, 'ATENCION-OTRO-HOSPITAL', DOC2, 'dir@t.test')
await diag(EB, 'K29.7', 'Gastritis', 'primary', {}, DOC2)
await close(EB, DOC2)
const rB = await call('GET', '/portal/clinical-history', PTB)
check('otro hospital: su paciente solo ve su atención', ok(rB) && rB.data.encounters.length === 1 && rB.data.encounters[0].id === EB && rB.data.encounters[0].providerName === null, fmt(rB))
check('el paciente del hospital 1 no ve la atención del hospital 2', !JSON.stringify(h).includes('ATENCION-OTRO-HOSPITAL') && !JSON.stringify(rB.data).includes('Dolor torácico'))

// ---- Acceso
check('el personal no puede usar el endpoint → 401/403', [401, 403].includes((await call('GET', '/portal/clinical-history', DOC)).status))
check('el admin no puede usar el endpoint → 401/403', [401, 403].includes((await call('GET', '/portal/clinical-history', A.tokens.admin)).status))
check('sin sesión → 401', (await call('GET', '/portal/clinical-history', null)).status === 401)
check('solo lectura: POST no existe', [404, 405].includes((await call('POST', '/portal/clinical-history', PT, {})).status))

// ---- Auditoría
const audited = t => Number(sql(`select count(*) from audit_logs where action='READ' and resource_type='${t}' and actor_user_id='${uid('pac@t.test')}' and after_summary->>'via'='portal' and after_summary->>'purpose'='clinical_history' and after_summary->>'patientId'='${pid}'`))
for (const t of ['encounter', 'diagnosis', 'clinical_note', 'patient_allergy', 'patient_document']) check(`lectura auditada: ${t}`, audited(t) >= 1, String(audited(t)))
check('la auditoría registra los ids leídos', sql(`select after_summary->>'count' from audit_logs where resource_type='encounter' and after_summary->>'purpose'='clinical_history' and after_summary->>'patientId'='${pid}' order by 1 desc limit 1`) === '2')

report()
