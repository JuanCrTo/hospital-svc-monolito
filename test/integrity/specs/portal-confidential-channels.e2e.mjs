// Confidencialidad en los demás canales del portal: si una atención tiene un diagnóstico confidencial (explícito o por
// la regla CIE-10), su motivo sale genérico y no se entregan sus documentos (epicrisis, incapacidades), fórmulas,
// órdenes, laboratorio, imágenes ni adjuntos (listados, detalle y descargas → 404; sin aviso de documento). Las notas
// nuevas de esa atención quedan confidenciales por defecto (auditado). El personal lo sigue viendo todo.
import { BASE, call, check, fmt, ok, receiveLot, report, rxLine, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('cc', 'admin@t.test', [['doc@t.test', ['physician', 'lab_technician']], ['local@t.test', ['pharmacist']]])
const DOC = A.tokens['doc@t.test'], PH = A.tokens['local@t.test']
const reg = (email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: 'cc', email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const pid = (await reg('pac@t.test', '7301')).data?.patientId
const PT = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
check('setup: paciente del portal', !!pid && !!PT)

const openEnc = async reason => (await call('POST', '/clinical/encounters', DOC, { patientId: pid, providerId: uid('doc@t.test'), reason })).data?.id
const note = (e, content, extra = {}) => call('POST', `/clinical/encounters/${e}/notes`, DOC, { noteType: 'discharge', content, ...extra })
const diag = (e, code, description, extra = {}) => call('POST', `/clinical/encounters/${e}/diagnoses`, DOC, { code, description, diagnosisType: 'primary', ...extra })
const close = e => call('PATCH', `/clinical/encounters/${e}/close`, DOC)
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')
async function upload(url, fields) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'doc.pdf')
  const res = await fetch(`${BASE}${url}`, { method: 'POST', headers: { authorization: `Bearer ${DOC}` }, body: fd })
  return { status: res.status, data: (await res.json().catch(() => null))?.data }
}
const dl = async url => (await fetch(`${BASE}${url}`, { headers: { authorization: `Bearer ${PT}` } })).status

const MEDS = {}
for (const [k, name] of [['S', 'MED-SECRETO Sertralina'], ['V', 'MED-VISIBLE Acetaminofén'], ['U', 'MED-DESRESERVADO Clonazepam']]) {
  MEDS[k] = (await call('POST', '/pharmacy/medications', PH, { code: `M${k}`, name, activeIngredient: name, concentration: '50 mg', unitOfMeasure: 'tableta' })).data?.id
  await receiveLot(PH, MEDS[k], `L-${k}`, '2030-01-01', 100)
}

/** Atención con todo lo que el portal puede mostrar: orden de laboratorio con resultado, imagen, adjunto, fórmula y documentos. */
async function fullEncounter(tag, reason, med) {
  const E = await openEnc(reason)
  const lab = (await call('POST', '/clinical/orders', DOC, { encounterId: E, orderType: 'lab', code: '906249', name: `EXAMEN-${tag}` })).data?.id
  const res = await call('POST', `/clinical/orders/${lab}/lab-results`, DOC, { analyteCode: 'X', analyteName: `ANALITO-${tag}`, value: '1', status: 'final' })
  const img = (await call('POST', '/clinical/orders', DOC, { encounterId: E, orderType: 'imaging', code: '883210', name: `IMAGEN-${tag}` })).data?.id
  const st = await call('POST', `/clinical/orders/${img}/imaging-studies`, DOC, { studyType: `ESTUDIO-${tag}`, findings: `HALLAZGO-${tag}`, status: 'final' })
  const att = await upload(`/clinical/orders/${lab}/attachments`, { category: 'order' })
  const rx = (await call('POST', '/pharmacy/prescriptions', DOC, { encounterId: E, lines: [rxLine(med, 2)] })).data?.id
  const epi = await upload(`/patients/${pid}/documents`, { category: 'discharge_summary', title: `EPICRISIS-${tag}`, encounterId: E })
  const inc = await upload(`/patients/${pid}/documents`, { category: 'disability_certificate', title: `INCAPACIDAD-${tag}`, encounterId: E })
  check(`setup: atención ${tag}`, !!E && !!lab && ok(res) && !!img && ok(st) && att.status === 201 && !!rx && epi.status === 201 && inc.status === 201, [fmt(res), fmt(st), att.status, rx, epi.status, inc.status].join(' | '))
  return { E, lab, img, att: att.data?.id, rx, epi: epi.data?.id, inc: inc.data?.id }
}

// ---- Atención confidencial (F32.1 por regla) + marcación automática de notas
const S = await fullEncounter('SECRETO', 'MOTIVO-SECRETO consulta psiquiatría', MEDS.S)
const nBefore = await note(S.E, 'NOTA-ANTES-DEL-DX: control')
const dS = await diag(S.E, 'F32.1', 'Episodio depresivo moderado')
check('diagnóstico F32.1 confidencial por regla', ok(dS) && dS.data?.confidential === true, fmt(dS))
const nAuto = await note(S.E, 'NOTA-AUTO-SECRETA: seguimiento')
const nExplicit = await note(S.E, 'NOTA-EXPLICITA-VISIBLE: el médico la libera', { confidential: false })
const nAmend = await note(S.E, 'NOTA-ANTES-V2: control', { amendsNoteId: nBefore.data?.id, amendmentReason: 'Se precisa' })
check('nota creada antes del diagnóstico: visible', nBefore.data?.confidential === false, fmt(nBefore))
check('nota nueva tras diagnóstico confidencial: marcada automáticamente', ok(nAuto) && nAuto.data?.confidential === true, fmt(nAuto))
check('marca explícita false se respeta', ok(nExplicit) && nExplicit.data?.confidential === false, fmt(nExplicit))
check('enmienda sin marca conserva la de la versión anterior (no se automarca)', ok(nAmend) && nAmend.data?.confidential === false, fmt(nAmend))
check('BD: la marca automática queda en la fila', sql(`select confidential from clinical_notes where id='${nAuto.data?.id}'`) === 't')
const src = id => sql(`select (after_summary->>'confidential') || '/' || (after_summary->>'confidentialitySource') from audit_logs where action='CREATE' and resource_type='clinical_note' and resource_id='${id}'`)
check('audit: origen de la marca automática', src(nAuto.data?.id) === 'true/encounter_diagnosis', src(nAuto.data?.id))
check('audit: origen explícito / por defecto / versión anterior', src(nExplicit.data?.id) === 'false/explicit' && src(nBefore.data?.id) === 'false/default' && src(nAmend.data?.id) === 'false/previous_version', [src(nExplicit.data?.id), src(nBefore.data?.id), src(nAmend.data?.id)].join(' '))

// Diagnóstico común marcado explícitamente también automarca.
const EX = await openEnc('Control explícito')
await diag(EX, 'K29.7', 'Gastritis', { confidential: true })
const nEx = await note(EX, 'NOTA-EX')
check('diagnóstico común marcado a mano → nota nueva marcada', nEx.data?.confidential === true, fmt(nEx))
// Diagnóstico F desmarcado por el médico → nota nueva visible.
const EF = await openEnc('Control F liberado')
await diag(EF, 'F41.1', 'Ansiedad', { confidential: false })
const nF = await note(EF, 'NOTA-F-LIBERADA')
check('diagnóstico F desmarcado → nota nueva no marcada', nF.data?.confidential === false, fmt(nF))
// Diagnóstico confidencial enmendado a no confidencial → ya no automarca.
const EA = await openEnc('Control enmendado')
const dA = await diag(EA, 'B24', 'VIH')
await diag(EA, 'B24', 'VIH', { amendsDiagnosisId: dA.data?.id, amendmentReason: 'Paciente autoriza', confidential: false })
const nA = await note(EA, 'NOTA-TRAS-ENMIENDA')
check('se usa la versión vigente del diagnóstico (enmendado a visible) → nota no marcada', nA.data?.confidential === false, fmt(nA))
await Promise.all([EX, EF, EA].map(close))
check('cierre atención confidencial', ok(await close(S.E)))

// ---- Atención visible
const V = await fullEncounter('VISIBLE', 'MOTIVO-VISIBLE control', MEDS.V)
await diag(V.E, 'J06.9', 'Infección respiratoria aguda')
await close(V.E)

// ---- Atención que deja de ser confidencial por enmienda (el filtro se recalcula, nada queda «pegado»)
const U = await fullEncounter('DESRESERVADO', 'MOTIVO-DESRESERVADO', MEDS.U)
const dU = await diag(U.E, 'F10.2', 'Dependencia de alcohol')
const histTxt = async () => JSON.stringify((await call('GET', '/portal/clinical-history', PT)).data)
const rxTxt = async () => JSON.stringify((await call('GET', '/portal/health/prescriptions', PT)).data)
check('antes de enmendar: su fórmula está oculta', !(await rxTxt()).includes('MED-DESRESERVADO'))

// ---- Portal: canal por canal
const hist = await call('GET', '/portal/clinical-history', PT)
const hs = hist.data?.encounters?.find(e => e.id === S.E), hv = hist.data?.encounters?.find(e => e.id === V.E)
check('historia: 200 y la atención confidencial sigue listada', ok(hist) && !!hs && !!hv, fmt(hist))
check('historia: motivo confidencial → genérico', hs?.reason === 'Atención médica', hs?.reason)
check('historia: motivo de atención común intacto', hv?.reason === 'MOTIVO-VISIBLE control', hv?.reason)
check('historia: sin epicrisis ni incapacidad de la atención confidencial', hs?.dischargeSummaries?.length === 0 && hs?.disabilityCertificates?.length === 0, JSON.stringify(hs))
check('historia: epicrisis e incapacidad de la atención común sí', hv?.dischargeSummaries?.length === 1 && hv?.disabilityCertificates?.length === 1)
check('historia: nota automarcada no sale; la liberada sí', !JSON.stringify(hist.data).includes('NOTA-AUTO-SECRETA') && JSON.stringify(hist.data).includes('NOTA-EXPLICITA-VISIBLE'))
check('historia: nada del motivo secreto en la respuesta', !JSON.stringify(hist.data).includes('MOTIVO-SECRETO'))
const audDocs = sql(`select after_summary->>'ids' from audit_logs where resource_type='patient_document' and after_summary->>'purpose'='clinical_history' order by timestamp desc limit 1`)
check('historia: auditoría registra solo los documentos entregados', !audDocs.includes(S.epi) && audDocs.includes(V.epi), audDocs)

const docs = await call('GET', '/portal/documents', PT)
const docsTxt = JSON.stringify(docs.data)
check('documentos: listado sin epicrisis/incapacidad confidenciales', ok(docs) && !docsTxt.includes('EPICRISIS-SECRETO') && !docsTxt.includes('INCAPACIDAD-SECRETO'), fmt(docs))
check('documentos: los de la atención común sí', docsTxt.includes('EPICRISIS-VISIBLE') && docsTxt.includes('INCAPACIDAD-VISIBLE'))
check('documentos: filtro por encounterId confidencial → vacío', (await call('GET', `/portal/documents?encounterId=${S.E}`, PT)).data?.length === 0)
check('documentos: descarga de epicrisis confidencial → 404', (await dl(`/portal/documents/${S.epi}/download`)) === 404)
check('documentos: descarga de incapacidad confidencial → 404', (await dl(`/portal/documents/${S.inc}/download`)) === 404)
check('documentos: descarga de epicrisis común → 200', (await dl(`/portal/documents/${V.epi}/download`)) === 200)

const de = await call('GET', '/portal/document-encounters', PT)
check('documentos por atención: la confidencial no aparece (sin documentos visibles); la común sí con su motivo', ok(de) && !de.data.some(e => e.id === S.E) && de.data.find(e => e.id === V.E)?.reason === 'MOTIVO-VISIBLE control' && !JSON.stringify(de.data).includes('MOTIVO-SECRETO'), JSON.stringify(de.data))

const notif = await call('GET', '/portal/notifications', PT)
const notifTxt = JSON.stringify(notif.data)
check('avisos: el aviso de la epicrisis confidencial existe en BD (se cargó antes del diagnóstico)', sql(`select count(*) from notifications where resource_id='${S.epi}'`) === '1')
check('avisos: sin aviso de documento de la atención confidencial; sí de la común', ok(notif) && !notifTxt.includes('EPICRISIS-SECRETO') && notifTxt.includes('EPICRISIS-VISIBLE'), fmt(notif))

const unread = await call('GET', '/portal/notifications/unread-count', PT)
check('avisos: el contador no incluye los avisos ocultos', ok(unread) && unread.data?.unreadCount === notif.data?.items?.filter(n => !n.readAt).length && notif.data?.meta?.total === notif.data?.items?.length, `${fmt(unread)} ${JSON.stringify(notif.data?.meta)}`)
const rx = await call('GET', '/portal/health/prescriptions', PT)
check('fórmulas: sin la de la atención confidencial; con la común', ok(rx) && !rx.data.some(p => p.id === S.rx) && rx.data.some(p => p.id === V.rx) && !JSON.stringify(rx.data).includes('MED-SECRETO'), fmt(rx))
const mr = await call('POST', '/portal/medication-requests', PT, { prescriptionId: S.rx, type: 'renewal' })
check('fórmulas: pedir renovación de la fórmula oculta → 404', mr.status === 404, fmt(mr))
check('fórmulas: la común sí se puede pedir', (await call('POST', '/portal/medication-requests', PT, { prescriptionId: V.rx, type: 'renewal' })).status === 201)

const orders = await call('GET', '/portal/health/orders', PT)
const ordTxt = JSON.stringify(orders.data)
check('órdenes: sin las de la atención confidencial', ok(orders) && !ordTxt.includes('EXAMEN-SECRETO') && !ordTxt.includes('IMAGEN-SECRETO') && ordTxt.includes('EXAMEN-VISIBLE'), fmt(orders))
check('órdenes: detalle de orden confidencial → 404', (await call('GET', `/portal/health/orders/${S.lab}`, PT)).status === 404)
check('órdenes: detalle de orden común → 200', ok(await call('GET', `/portal/health/orders/${V.lab}`, PT)))

const labs = await call('GET', '/portal/health/lab-results', PT)
check('laboratorio: sin resultados de la atención confidencial', ok(labs) && !JSON.stringify(labs.data).includes('ANALITO-SECRETO') && JSON.stringify(labs.data).includes('ANALITO-VISIBLE'), fmt(labs))
const imgs = await call('GET', '/portal/health/imaging-studies', PT)
check('imágenes: sin estudios de la atención confidencial', ok(imgs) && !JSON.stringify(imgs.data).includes('HALLAZGO-SECRETO') && JSON.stringify(imgs.data).includes('HALLAZGO-VISIBLE'), fmt(imgs))

const clin = await call('GET', '/portal/documents/clinical', PT)
check('adjuntos clínicos: sin los de órdenes confidenciales', ok(clin) && !clin.data.some(a => a.id === S.att) && clin.data.some(a => a.id === V.att), fmt(clin))
check('adjuntos clínicos: descarga de adjunto confidencial → 404', (await dl(`/portal/documents/clinical/${S.att}/download`)) === 404)
check('adjuntos clínicos: descarga de adjunto común → 200', (await dl(`/portal/documents/clinical/${V.att}/download`)) === 200)

// ---- Enmienda que libera la atención: todos los canales la vuelven a mostrar
await diag(U.E, 'F10.2', 'Dependencia de alcohol', { amendsDiagnosisId: dU.data?.id, amendmentReason: 'Paciente autoriza', confidential: false })
check('tras liberar el diagnóstico: su fórmula vuelve a verse', (await rxTxt()).includes('MED-DESRESERVADO'))
check('tras liberar el diagnóstico: su epicrisis vuelve a verse', JSON.stringify((await call('GET', '/portal/documents', PT)).data).includes('EPICRISIS-DESRESERVADO'))

// ---- Legado (marca NULL): la regla por defecto también oculta los canales
const EL = await openEnc('MOTIVO-LEGADO psiquiatría')
const dL = await diag(EL, 'F20.0', 'Esquizofrenia', { confidential: false })
const rxL = (await call('POST', '/pharmacy/prescriptions', DOC, { encounterId: EL, lines: [rxLine(MEDS.S, 1)], duplicateTherapyReason: 'Continúa el mismo tratamiento (prueba)' })).data?.id
await close(EL)
sql(`begin; alter table diagnoses disable trigger trg_diagnoses_immutable; update diagnoses set confidential=null where id='${dL.data?.id}'; alter table diagnoses enable trigger trg_diagnoses_immutable; commit;`)
const rxAfter = await call('GET', '/portal/health/prescriptions', PT)
const hl = (await call('GET', '/portal/clinical-history', PT)).data?.encounters?.find(e => e.id === EL)
check('legado F20 sin marca: fórmula oculta y motivo genérico', !rxAfter.data.some(p => p.id === rxL) && hl?.reason === 'Atención médica', `${JSON.stringify(hl?.reason)}`)

// ---- El personal sigue viendo todo
const staffDocs = JSON.stringify((await call('GET', `/patients/${pid}/documents`, DOC)).data)
check('personal: ve epicrisis e incapacidad confidenciales', staffDocs.includes('EPICRISIS-SECRETO') && staffDocs.includes('INCAPACIDAD-SECRETO'))
const staffEnc = await call('GET', `/clinical/encounters/${S.E}`, DOC)
check('personal: ve el motivo real', staffEnc.data?.reason === 'MOTIVO-SECRETO consulta psiquiatría', fmt(staffEnc))
check('personal: ve la orden confidencial', ok(await call('GET', `/clinical/orders/${S.lab}`, DOC)))

report()
