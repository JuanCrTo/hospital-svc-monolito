// Marca de confidencialidad (solo portal): diagnósticos y notas marcados no salen en «Mi historia clínica»; la regla por
// defecto marca CIE-10 de salud mental (F), VIH y violencia sexual; el personal lo ve todo; el cambio de marca va por
// enmienda (filas inmutables) y queda auditado; el aviso del portal es fijo y no revela qué se ocultó; aislamiento.
import { call, check, fmt, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('cf', 'admin@t.test', [['doc@t.test', ['physician']]])
const DOC = A.tokens['doc@t.test']
const reg = (slug, email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const signIn = async e => (await call('POST', '/auth/sign-in', null, { email: e, password: 'Paciente#2026' })).data?.access_token
const pid = (await reg('cf', 'pac@t.test', '7101')).data?.patientId
const pid2 = (await reg('cf', 'pac2@t.test', '7102')).data?.patientId
const PT = await signIn('pac@t.test')
const PT2 = await signIn('pac2@t.test')
check('setup: dos pacientes del portal', !!pid && !!pid2 && !!PT && !!PT2)

const openEnc = async (patientId, reason, token = DOC, email = 'doc@t.test') => (await call('POST', '/clinical/encounters', token, { patientId, providerId: uid(email), reason })).data?.id
const note = (e, noteType, content, extra = {}, token = DOC) => call('POST', `/clinical/encounters/${e}/notes`, token, { noteType, content, ...extra })
const diag = (e, code, description, diagnosisType, extra = {}, token = DOC) => call('POST', `/clinical/encounters/${e}/diagnoses`, token, { code, description, diagnosisType, ...extra })
const close = (e, token = DOC) => call('PATCH', `/clinical/encounters/${e}/close`, token)

// ---- Atención 1: F-código por regla, VIH explícito, uno sensible desmarcado por el médico, uno común; notas.
const E1 = await openEnc(pid, 'Consulta')
const dPrim = await diag(E1, 'I10', 'Hipertensión esencial', 'primary')
const dF = await diag(E1, 'F32.1', 'DX-SECRETO-DEPRESION', 'secondary')
const dF2 = await diag(E1, 'F41.1', 'DX-ANSIEDAD-VISIBLE', 'secondary', { confidential: false })
const dExp = await diag(E1, 'K29.7', 'DX-GASTRITIS-MARCADA', 'secondary', { confidential: true })
const dHiv = await diag(E1, 'B24', 'DX-SECRETO-VIH', 'secondary')
const nDis = await note(E1, 'discharge', 'EGRESO-VISIBLE: control en 1 mes')
const nDisC = await note(E1, 'discharge', 'EGRESO-SECRETO: seguimiento por psiquiatría', { confidential: true })
check('setup: atención 1', [dPrim, dF, dF2, dExp, dHiv, nDis, nDisC].every(ok), [dPrim, dF, dF2, dExp, dHiv, nDis, nDisC].map(fmt).join(' | '))

check('regla por defecto: F32.1 queda confidencial', dF.data?.confidential === true, fmt(dF))
check('regla por defecto: B24 (VIH) queda confidencial', dHiv.data?.confidential === true, fmt(dHiv))
check('código común sin marca → visible', dPrim.data?.confidential === false, fmt(dPrim))
check('el médico puede desmarcar un F-código', dF2.data?.confidential === false, fmt(dF2))
check('el médico puede marcar un código común', dExp.data?.confidential === true, fmt(dExp))
check('nota: por defecto visible, marca explícita respetada', nDis.data?.confidential === false && nDisC.data?.confidential === true)
check('BD: la marca queda en la fila', sql(`select confidential from diagnoses where id='${dF.data?.id}'`) === 't' && sql(`select confidential from clinical_notes where id='${nDis.data?.id}'`) === 'f')
check('audit CREATE registra la marca y su origen', sql(`select after_summary->>'confidential' || '/' || (after_summary->>'confidentialitySource') from audit_logs where action='CREATE' and resource_type='diagnosis' and resource_id='${dF.data?.id}'`) === 'true/default')

// Enmiendas: sin indicar marca la conservan; con marca la cambian (auditado).
const dFkeep = await diag(E1, 'F32.2', 'DX-SECRETO-DEPRESION-GRAVE', 'secondary', { amendsDiagnosisId: dF.data?.id, amendmentReason: 'Se precisa gravedad' })
const dExpOff = await diag(E1, 'K29.7', 'DX-GASTRITIS-VISIBLE', 'secondary', { amendsDiagnosisId: dExp.data?.id, amendmentReason: 'Paciente autoriza', confidential: false })
check('enmienda sin marca conserva la confidencialidad', ok(dFkeep) && dFkeep.data?.confidential === true, fmt(dFkeep))
check('enmienda con marca la cambia', ok(dExpOff) && dExpOff.data?.confidential === false, fmt(dExpOff))
const chg = sql(`select (before_summary->>'confidential') || '>' || (after_summary->>'confidential') || '/' || (after_summary->>'confidentialityChanged') from audit_logs where action='CREATE' and resource_type='diagnosis' and resource_id='${dExpOff.data?.id}'`)
check('cambio de marca auditado (antes → después)', chg === 'true>false/true', chg)
check('la fila original sigue intacta (inmutable)', sql(`select confidential from diagnoses where id='${dExp.data?.id}'`) === 't')
check('UPDATE directo de la marca rechazado por la BD', (() => { try { sql(`update diagnoses set confidential=false where id='${dF.data?.id}'`); return false } catch { return true } })())
const c1 = await close(E1)
check('cierre de la atención 1', ok(c1), fmt(c1))

// Tras el cierre: solo por enmienda (motivo); una nota nueva sin enmienda sigue rechazada.
const nDisCOff = await note(E1, 'discharge', 'EGRESO-SECRETO-AHORA-VISIBLE', { amendsNoteId: nDisC.data?.id, amendmentReason: 'Se revisa reserva', confidential: false })
const nKeep = await note(E1, 'discharge', 'EGRESO-VISIBLE-V2: control en 1 mes', { amendsNoteId: nDis.data?.id, amendmentReason: 'Se agrega fecha' })
check('tras el cierre la marca cambia por enmienda', ok(nDisCOff) && nDisCOff.data?.confidential === false, fmt(nDisCOff))
check('enmienda de nota sin marca conserva la anterior', ok(nKeep) && nKeep.data?.confidential === false, fmt(nKeep))
const nKeepC = await note(E1, 'discharge', 'EGRESO-SECRETO-2', { amendsNoteId: nDisCOff.data?.id, amendmentReason: 'Se vuelve a reservar', confidential: true })
check('se puede volver a reservar (audit confidentialityChanged)', ok(nKeepC) && sql(`select after_summary->>'confidentialityChanged' from audit_logs where resource_type='clinical_note' and action='CREATE' and resource_id='${nKeepC.data?.id}'`) === 'true')
check('tras el cierre no se agregan notas sin enmienda', (await note(E1, 'discharge', 'X', { confidential: true })).status === 409)

// ---- Atención 2: sin nada confidencial.
const E2 = await openEnc(pid, 'Control')
await diag(E2, 'Z00.0', 'Examen médico general', 'primary')
await close(E2)

// ---- Legado (marca NULL): un F-código previo a la migración se oculta por regla; su nota de egreso también.
const E3 = await openEnc(pid, 'Atención antigua')
const dLeg = await diag(E3, 'J00', 'Rinofaringitis', 'primary')
const dLegF = await diag(E3, 'F10.2', 'DX-SECRETO-LEGADO', 'secondary', { confidential: false })
const nLeg = await note(E3, 'discharge', 'EGRESO-SECRETO-LEGADO')
await close(E3)
const nLegVis = await openEnc(pid, 'Atención antigua visible')
await diag(nLegVis, 'J01', 'Sinusitis', 'primary')
const nLeg2 = await note(nLegVis, 'discharge', 'EGRESO-LEGADO-VISIBLE')
await close(nLegVis)
// Simula filas anteriores a la migración (marca NULL); se desactiva el trigger de inmutabilidad solo para el montaje.
sql(`begin; alter table diagnoses disable trigger trg_diagnoses_immutable; alter table clinical_notes disable trigger trg_clinical_notes_immutable;
  update diagnoses set confidential=null where id in ('${dLeg.data?.id}','${dLegF.data?.id}'); update clinical_notes set confidential=null where id in ('${nLeg.data?.id}','${nLeg2.data?.id}');
  alter table diagnoses enable trigger trg_diagnoses_immutable; alter table clinical_notes enable trigger trg_clinical_notes_immutable; commit;`)

// ---- Portal
const r = await call('GET', '/portal/clinical-history', PT)
check('GET /portal/clinical-history → 200', ok(r), fmt(r))
const h = r.data ?? {}
const txt = JSON.stringify(h)
const e1 = h.encounters?.find(e => e.id === E1)
check('no se muestran diagnósticos ni notas confidenciales', !txt.includes('DX-SECRETO') && !txt.includes('EGRESO-SECRETO') && !txt.includes('F32') && !txt.includes('B24') && !txt.includes('F10'), txt)
check('sí se muestran los no confidenciales (incluido el F desmarcado y el desreservado)', ['I10', 'DX-ANSIEDAD-VISIBLE', 'DX-GASTRITIS-VISIBLE'].every(s => txt.includes(s)) && e1?.diagnoses?.length === 3, JSON.stringify(e1?.diagnoses))
check('nota de egreso visible (versión vigente)', e1?.dischargeNotes?.length === 1 && e1.dischargeNotes[0].content.startsWith('EGRESO-VISIBLE-V2'), JSON.stringify(e1?.dischargeNotes))
check('legado: F-código y su nota se ocultan; lo común se muestra', txt.includes('Rinofaringitis') && txt.includes('EGRESO-LEGADO-VISIBLE') && !txt.includes('DX-SECRETO-LEGADO'))
check('aviso genérico presente', h.restrictedNotice === 'Parte de tu información solo se entrega por solicitud en el hospital.', String(h.restrictedNotice))
check('la respuesta no expone la marca ni conteos de lo oculto', !txt.includes('confidential') && !/hidden|restricted(Count|Items)/i.test(txt))

// El aviso no depende de que haya algo oculto (no revela su existencia).
const r2 = await call('GET', '/portal/clinical-history', PT2)
check('paciente sin nada oculto recibe el mismo aviso', ok(r2) && r2.data.restrictedNotice === h.restrictedNotice && Object.keys(r2.data).sort().join() === Object.keys(h).sort().join(), fmt(r2))
const aud = sql(`select after_summary->>'ids' from audit_logs where resource_type='diagnosis' and after_summary->>'purpose'='clinical_history' and after_summary->>'patientId'='${pid}' order by timestamp desc limit 1`)
check('la auditoría del portal registra solo lo entregado', !aud.includes(dF.data?.id) && !aud.includes(dHiv.data?.id) && aud.includes(dPrim.data?.id), aud)

// ---- Personal: ve todo con su marca
const sd = await call('GET', `/clinical/encounters/${E1}/diagnoses`, DOC)
const sn = await call('GET', `/clinical/encounters/${E1}/notes`, DOC)
const sdTxt = JSON.stringify(sd.data)
check('el personal ve los diagnósticos confidenciales con su marca', ok(sd) && sdTxt.includes('DX-SECRETO-VIH') && sd.data.find(x => x.id === dHiv.data?.id)?.confidential === true, fmt(sd))
check('el personal ve las notas confidenciales con su marca', ok(sn) && sn.data.find(x => x.id === nKeepC.data?.id)?.confidential === true)
const se = await call('GET', `/clinical/encounters/${E3}`, DOC)
check('legado: el personal ve la marca efectiva por regla', ok(se) && se.data.diagnoses.find(x => x.id === dLegF.data?.id)?.confidential === true, fmt(se))
check('validación: confidential debe ser booleano → 400', (await diag(E2, 'R51', 'x', 'secondary', { confidential: 'si' })).status === 400)

// ---- Aislamiento entre hospitales
const B = await setupTenant('cf2', 'badmin@t.test', [['dir@t.test', ['physician']]])
const DOC2 = B.tokens['dir@t.test']
const pidB = (await reg('cf2', 'pacb@t.test', '7101')).data?.patientId
const PTB = await signIn('pacb@t.test')
const EB = await openEnc(pidB, 'Otro hospital', DOC2, 'dir@t.test')
await diag(EB, 'K29.7', 'DX-OTRO-HOSPITAL', 'primary', {}, DOC2)
await close(EB, DOC2)
const rB = await call('GET', '/portal/clinical-history', PTB)
check('otro hospital: solo lo suyo y sin lo confidencial del hospital 1', ok(rB) && rB.data.encounters.length === 1 && !JSON.stringify(rB.data).includes('DX-SECRETO') && !JSON.stringify(rB.data).includes('DX-ANSIEDAD'), fmt(rB))
check('otro hospital no puede enmendar el diagnóstico confidencial ajeno', [403, 404].includes((await diag(E1, 'F32.1', 'x', 'secondary', { amendsDiagnosisId: dFkeep.data?.id, amendmentReason: 'x', confidential: false }, DOC2)).status))

report()
