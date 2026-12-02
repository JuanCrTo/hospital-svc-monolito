// Fase 2 · concurrencia y modelo: antecedentes versionados, procedimientos, camas, urgencias↔hospitalización, dosificación.
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { tokens } = await setupTenant('cm', 'admin@t.test', [['doc@t.test', ['physician', 'head_nurse', 'admissions']], ['dir@t.test', ['physician', 'admissions']], ['local@t.test', ['pharmacist']]])
const D = tokens['doc@t.test'], D2 = tokens['dir@t.test'], PH = tokens['local@t.test'], A = tokens.admin
const patient = async n => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(n), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1980-01-01', location: 'x' })).data.id
const enc = async (p, token = D) => (await call('POST', '/clinical/encounters', token, { patientId: p, providerId: uid(token === D ? 'doc@t.test' : 'dir@t.test') })).data?.id
const pid = await patient(8001)
const E1 = await enc(pid)

// ── 1. Antecedentes versionados ──────────────────────────────────
const bg = (await call('POST', `/patients/${pid}/background`, D, { type: 'patologico', description: 'Hipertensión arterial', cie10Code: 'I10' })).data
check('background created at version 1', bg?.version === 1)
const u1 = await call('PATCH', `/patients/${pid}/background/${bg.id}`, D, { notes: 'Controlada con losartán', version: 1 })
check('update with current version → version 2', ok(u1) && u1.data?.version === 2, fmt(u1))
check('stale version → 409 (no lost update)', (await call('PATCH', `/patients/${pid}/background/${bg.id}`, D2, { notes: 'Otra edición', version: 1 })).status === 409)
const race = await Promise.all([
  call('PATCH', `/patients/${pid}/background/${bg.id}`, D, { status: 'inactivo', version: 2 }),
  call('PATCH', `/patients/${pid}/background/${bg.id}`, D2, { notes: 'Edición simultánea', version: 2 })
])
check('two simultaneous edits of the same version → one wins, other 409', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 1, race.map(fmt).join(' | '))
await Promise.all([
  call('POST', `/patients/${pid}/background/${bg.id}/void`, D, { reason: 'Registrado en el paciente equivocado' }),
  call('PATCH', `/patients/${pid}/background/${bg.id}`, D2, { notes: 'Intento de edición durante la anulación' })
])
check('void vs concurrent edit: record ends voided (cannot be un-voided)', sql(`select voided_at is not null from patient_backgrounds where id='${bg.id}'`) === 't')
check('editing a voided record → 409', (await call('PATCH', `/patients/${pid}/background/${bg.id}`, D, { notes: 'x' })).status === 409)
const hist = await call('GET', `/patients/${pid}/background/${bg.id}/history`, D)
const types = (hist.data ?? []).map(v => v.changeType)
check('history keeps every version (create → updates → void), consecutive', ok(hist) && types[0] === 'create' && types.at(-1) === 'void' && hist.data.every((v, i) => v.version === i + 1))
check('audit no longer copies clinical text', sql(`select count(*) from audit_logs where resource_id='${bg.id}' and (before_summary::text like '%losart%' or after_summary::text like '%losart%')`) === '0')
const bg2 = (await call('POST', `/patients/${pid}/background`, D, { type: 'quirurgico', description: 'Apendicectomía' })).data
check('DB: clinical fields of an active record cannot change', /Only status and notes/.test(sqlErr(`update patient_backgrounds set description='x', version=version+1, updated_by=recorded_by where id='${bg2.id}'`)))
check('DB: records cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from patient_backgrounds where id='${bg2.id}'`)))
check('DB: versions are immutable', /append-only/.test(sqlErr(`update patient_background_versions set notes='x' where background_id='${bg.id}'`)))

// ── 2. Procedimientos ────────────────────────────────────────────
const proc = (await call('POST', '/clinical/procedures', D, { encounterId: E1, patientId: pid, cupsCode: '863101', name: 'Biopsia de piel', procedureType: 'menor', indication: 'Lesión pigmentada en dorso', requiresConsent: false })).data
const sch = await call('PATCH', `/clinical/procedures/${proc?.id}/schedule`, D, { scheduledAt: new Date(Date.now() + 3600e3).toISOString(), responsibleProfessionalId: uid('doc@t.test') })
const st = await call('POST', `/clinical/procedures/${proc?.id}/start`, D, {})
check('procedure requested → scheduled → in progress', !!proc?.id && ok(sch) && ok(st), `${fmt(sch)} ${fmt(st)}`)
const pr = await Promise.all([
  call('POST', `/clinical/procedures/${proc.id}/complete`, D, { anesthesiaType: 'local', technique: 'Punch 4 mm', findings: 'Lesión pigmentada', pathologySamplesSent: true }),
  call('POST', `/clinical/procedures/${proc.id}/suspend`, D2, { reason: 'Paciente refiere malestar' })
])
check('complete vs suspend at the same time → exactly one wins', pr.filter(ok).length === 1 && pr.filter(r => r.status === 409).length === 1, pr.map(fmt).join(' | '))
const final = sql(`select status||'|'||version from procedures where id='${proc.id}'`)
check('procedure ends in a single consistent state (version 4)', /^(realizado|suspendido)\|4$/.test(final), final)
if (final.startsWith('realizado')) check('DB: performed procedure is sealed (use addenda)', /can no longer change/.test(sqlErr(`update procedures set findings='x', version=version+1 where id='${proc.id}'`)))
else check('DB: identity of a procedure cannot change', /identity/.test(sqlErr(`update procedures set cups_code='000', version=version+1 where id='${proc.id}'`)))
check('DB: procedures cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from procedures where id='${proc.id}'`)))

// ── 3. Estados de cama ───────────────────────────────────────────
const bed = async code => (await call('POST', '/hospitalization/beds', D, { code, ward: 'Medicina' })).data?.id
const B1 = await bed('201'), B2 = await bed('202'), B3 = await bed('203')
const bedStatus = b => sql(`select status||coalesce(':'||isolation_type,'') from beds where id='${b}'`)
const adm = await call('POST', '/hospitalization/admissions', D, { encounterId: E1, bedId: B1 })
check('admission → bed occupied', ok(adm) && bedStatus(B1) === 'occupied', `${fmt(adm)} ${bedStatus(B1)}`)
check('manual available → occupied is not allowed', (await call('PATCH', `/hospitalization/beds/${B2}/status`, D, { status: 'occupied' })).status === 409)
check('isolation requires a type', (await call('PATCH', `/hospitalization/beds/${B1}/status`, D, { status: 'isolation' })).status === 400)
const iso = await call('PATCH', `/hospitalization/beds/${B1}/status`, D, { status: 'isolation', isolationType: 'droplet', reason: 'Sospecha de influenza' })
check('occupied → isolation (droplet)', ok(iso) && bedStatus(B1) === 'isolation:droplet', fmt(iso))
const tr = await call('POST', `/hospitalization/admissions/${adm.data.id}/transfer`, D, { bedId: B2, reason: 'Habitación individual' })
check('transfer: origin → cleaning, target keeps the isolation', ok(tr) && bedStatus(B1) === 'cleaning' && bedStatus(B2) === 'isolation:droplet', `${fmt(tr)} ${bedStatus(B1)} ${bedStatus(B2)}`)
const pid2 = await patient(8002)
const E2 = await enc(pid2)
check('a bed in cleaning cannot receive a patient', (await call('POST', '/hospitalization/admissions', D, { encounterId: E2, bedId: B1 })).status === 409)
const clean = await Promise.all([
  call('PATCH', `/hospitalization/beds/${B1}/status`, D, { status: 'available', reason: 'Aseo terminal completado' }),
  call('PATCH', `/hospitalization/beds/${B1}/status`, D, { status: 'maintenance', reason: 'Daño en barandas' })
])
check('two simultaneous manual changes → one wins', clean.filter(ok).length === 1 && clean.filter(r => r.status === 409).length === 1, clean.map(fmt).join(' | '))
await call('PATCH', `/hospitalization/beds/${B3}/status`, D, { status: 'maintenance', reason: 'Revisión' })
await call('PATCH', `/hospitalization/beds/${B3}/status`, D, { status: 'available', reason: 'Lista' })
const dis = await call('PATCH', `/hospitalization/admissions/${adm.data.id}/discharge`, D)
check('discharge → bed goes to cleaning (not straight to available)', ok(dis) && bedStatus(B2) === 'cleaning', `${fmt(dis)} ${bedStatus(B2)}`)
const h = await call('GET', `/hospitalization/beds/${B2}/history`, D)
check('bed history records each change', ok(h) && h.data.map(x => x.toStatus).join('>') === 'available>isolation>cleaning', JSON.stringify(h.data?.map(x => x.toStatus)))
check('DB: a bed cannot be occupied without a patient (checked at commit)', /has no active assignment/.test(sqlErr(`update beds set status='occupied', status_reason='x' where id='${B3}'`)))
check('DB: invalid transition rejected', /Invalid bed transition/.test(sqlErr(`update beds set status='cleaning' where id='${B3}'`)))

// ── 4. Urgencias ↔ hospitalización ───────────────────────────────
const pid3 = await patient(8003)
const visit = (await call('POST', '/emergency/visits', D, { patientId: pid3, arrivalMode: 'ambulancia', chiefComplaint: 'Disnea' })).data
await call('POST', `/emergency/visits/${visit.id}/triages`, D, { level: 2 })
const E3 = await enc(pid3)
await call('POST', `/emergency/visits/${visit.id}/attention`, D, { encounterId: E3 })
check('hospitalization disposition without admission → 400', (await call('POST', `/emergency/visits/${visit.id}/disposition`, D, { disposition: 'hospitalizacion' })).status === 400)
const other = (await call('POST', '/hospitalization/admissions', D, { encounterId: E2, bedId: B3 })).data
const wrong = await call('POST', `/emergency/visits/${visit.id}/disposition`, D, { disposition: 'hospitalizacion', admissionId: other.id })
check("another patient's admission → 409 (rolled back)", wrong.status === 409 && sql(`select status from emergency_visits where id='${visit.id}'`) === 'en_atencion', fmt(wrong))
const B4 = await bed('204')
const adm3 = (await call('POST', '/hospitalization/admissions', D, { encounterId: E3, bedId: B4 })).data
const good = await call('POST', `/emergency/visits/${visit.id}/disposition`, D, { disposition: 'hospitalizacion', admissionId: adm3.id })
check('hospitalization disposition linked to the real admission', ok(good) && good.data?.admissionId === adm3.id, fmt(good))
check('DB: discharged ER visit is sealed', /is closed/.test(sqlErr(`update emergency_visits set disposition_notes='x' where id='${visit.id}'`)))
check('DB: discharged admission is sealed', /is closed/.test(sqlErr(`update admissions set admitted_at=now() where id='${adm.data.id}'`)))

// ── 5. Dosificación estructurada ──────────────────────────────────
const med = async (code, name, activeIngredient, extra = {}) => (await call('POST', '/pharmacy/medications', PH, { code, name, activeIngredient, concentration: '500 mg', unitOfMeasure: 'tableta', ...extra })).data?.id
const PCM = await med('PCM', 'Paracetamol 500 mg', 'Paracetamol', { doseUnit: 'mg', maxDailyDose: 4000 })
const PCM2 = await med('PCM2', 'Paracetamol + Codeína', 'Paracetamol + Codeína')
const IBU = await med('IBU', 'Ibuprofeno 400 mg', 'Ibuprofeno')
const cfg = await call('PATCH', `/pharmacy/medications/${IBU}/dosing`, PH, { doseUnit: 'mg', maxDailyDose: 2400 })
check('medication dosing configured', ok(cfg) && cfg.data?.maxDailyDose === 2400, fmt(cfg))
const E4 = await enc(await patient(8004))
const L = (m, dose, hours, extra = {}) => ({ medicationId: m, doseAmount: dose, doseUnit: 'mg', route: 'oral', frequencyHours: hours, durationDays: 5, quantity: 10, ...extra })
const rx = (lines, extra = {}, e = E4) => call('POST', '/pharmacy/prescriptions', D, { encounterId: e, lines, ...extra })
check('line without structured dosing → 400', (await call('POST', '/pharmacy/prescriptions', D, { encounterId: E4, lines: [{ medicationId: PCM, dosage: '1 tab', frequency: 'c/8h', quantity: 10 }] })).status === 400)
const over = await rx([L(PCM, 1000, 4)])
check('1000 mg every 4 h (6000 mg/day > 4000) → 409', over.status === 409 && /Maximum daily dose/.test(JSON.stringify(over.raw)), fmt(over))
check('wrong unit vs max-dose unit → 400', (await rx([L(PCM, 1, 8, { doseUnit: 'g' })])).status === 400)
const okRx = await rx([L(PCM, 1000, 8)])
check('1000 mg every 8 h (3000 mg/day) → allowed, structured fields stored', ok(okRx) && okRx.data?.lines?.[0]?.frequencyHours === 8 && /1000 mg/.test(okRx.data?.lines?.[0]?.dosage), fmt(okRx))
const dup = await rx([L(PCM2, 500, 8)])
check('same active ingredient already in an active prescription → 409 (duplication)', dup.status === 409 && /Therapeutic duplication/.test(JSON.stringify(dup.raw)), fmt(dup))
const dupOk = await rx([L(PCM2, 500, 8)], { duplicateTherapyReason: 'Rescate analgésico nocturno indicado por dolor oncológico' })
check('justified duplication accepted and audited', ok(dupOk) && sql(`select count(*) from audit_logs where resource_type='duplicate_therapy_override' and resource_id='${dupOk.data?.id}'`) === '1', fmt(dupOk))
const overOk = await rx([L(IBU, 800, 6)], { doseOverrideReason: 'Dosis antiinflamatoria máxima por 48 h, indicación de reumatología' })
check('justified dose override accepted and audited', ok(overOk) && sql(`select count(*) from audit_logs where resource_type='dose_override' and resource_id='${overOk.data?.id}'`) === '1', fmt(overOk))
check('same ingredient twice in one prescription → 409', (await rx([L(IBU, 400, 8), L(IBU, 200, 8)], {}, await enc(await patient(8005)))).status === 409)
check('DB: new unstructured line rejected', /chk_prescription_lines_structured/.test(sqlErr(`insert into prescription_lines (prescription_id, medication_id, dosage, frequency, quantity) values ('${okRx.data.id}', '${PCM}', 'x', 'y', 1)`)))
report()
