// Portal: el paciente pide renovación o entrega de una fórmula suya; el personal (médico / farmacia) la resuelve.
// Cubre propiedad, vigencia, no duplicar, cancelar, permisos, máquina de estados en BD, aislamiento, aviso y auditoría.
import { call, check, fmt, ok, receiveLot, report, rxLine, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const A = await setupTenant('mr', 'admin@t.test', [
  ['doc@t.test', ['physician']],
  ['local@t.test', ['pharmacist']],
  ['dir@t.test', ['nurse']],
  ['billing@t.test', ['billing_clerk']]
])
const T = A.T.id
const DOC = A.tokens['doc@t.test'], PH = A.tokens['local@t.test'], NUR = A.tokens['dir@t.test'], BL = A.tokens['billing@t.test']

const reg = (email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: 'mr', email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'Ana', middlename: 'B', lastname: 'Ruiz', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const signIn = async email => (await call('POST', '/auth/sign-in', null, { email, password: 'Paciente#2026' })).data?.access_token
const pid = (await reg('pac@t.test', '8201')).data?.patientId
const pid2 = (await reg('pac2@t.test', '8202')).data?.patientId
const PT = await signIn('pac@t.test'), PT2 = await signIn('pac2@t.test')
check('setup: pacientes del portal', !!pid && !!pid2 && !!PT && !!PT2)

const MED = (await call('POST', '/pharmacy/medications', PH, { code: 'LOS', name: 'Losartán 50 mg', activeIngredient: 'Losartán', concentration: '50 mg', unitOfMeasure: 'tableta' })).data?.id
await receiveLot(PH, MED, 'L-LOS', '2030-01-01', 200)
const enc = async p => (await call('POST', '/clinical/encounters', DOC, { patientId: p, providerId: uid('doc@t.test') })).data?.id
const E1 = await enc(pid), E2 = await enc(pid2)
const newRx = async e => (await call('POST', '/pharmacy/prescriptions', DOC, { encounterId: e, lines: [rxLine(MED, 2)], duplicateTherapyReason: 'Fórmulas sucesivas del mismo tratamiento crónico (prueba)' })).data?.id
const RX1 = await newRx(E1), RX2 = await newRx(E1), RX3 = await newRx(E1), RX_OLD = await newRx(E1), RX_OTHER = await newRx(E2)
check('setup: fórmulas', [RX1, RX2, RX3, RX_OLD, RX_OTHER].every(Boolean), `${RX1} ${RX_OTHER}`)
// Antigüedad sembrada por SQL (las fórmulas son inmutables vía API/trigger).
const age = (id, days) => sql(`select set_config('app.tenant_id','${T}',false); set session_replication_role = replica; update prescriptions set created_at = now() - interval '${days} days' where id='${id}'`)
age(RX2, 45)
age(RX_OLD, 120)

const create = (token, prescriptionId, type, note) => call('POST', '/portal/medication-requests', token, { prescriptionId, type, note })

// 1. Crear
const d1 = await create(PT, RX1, 'delivery', 'Recojo el viernes')
check('el paciente pide la entrega de su fórmula vigente → 201 pending', d1.status === 201 && d1.data?.status === 'pending' && d1.data?.type === 'delivery' && d1.data?.medications?.[0] === 'Losartán 50 mg', fmt(d1))
const r1 = await create(PT, RX1, 'renewal')
check('también puede pedir su renovación (otro tipo) → 201', r1.status === 201, fmt(r1))
check('tipo inválido → 400', (await create(PT, RX1, 'refill')).status === 400)
check('nota de más de 500 caracteres → 400', (await create(PT, RX3, 'delivery', 'x'.repeat(501))).status === 400)

// 2. No duplicar (también simultáneo)
const dup = await create(PT, RX1, 'delivery')
check('segunda entrega pendiente de la misma fórmula → 409', dup.status === 409, fmt(dup))
const race = await Promise.all(Array.from({ length: 6 }, () => create(PT, RX3, 'renewal')))
check('6 renovaciones simultáneas → exactamente una', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 5, race.map(r => r.status).join(','))
check('BD: índice único de solicitudes abiertas', /duplicate key/.test(sqlErr(`select set_config('app.tenant_id','${T}',false); insert into patient_medication_requests (tenant_id, facility_id, patient_id, prescription_id, type, requested_by) select tenant_id, facility_id, patient_id, prescription_id, type, requested_by from patient_medication_requests where id='${d1.data?.id}'`)))

// 3. Propiedad y vigencia
check('fórmula de OTRO paciente → 404', (await create(PT, RX_OTHER, 'delivery')).status === 404)
check('fórmula inexistente → 404', (await create(PT, '00000000-0000-4000-8000-000000000000', 'delivery')).status === 404)
check('entrega de fórmula vencida (45 días) → 409', (await create(PT, RX2, 'delivery')).status === 409)
const r2 = await create(PT, RX2, 'renewal')
check('renovación de fórmula recién vencida (45 días) → 201', r2.status === 201, fmt(r2))
check('renovación de fórmula de 120 días → 409', (await create(PT, RX_OLD, 'renewal')).status === 409)
check('el personal no usa el endpoint del portal', [401, 403].includes((await call('POST', '/portal/medication-requests', DOC, { prescriptionId: RX1, type: 'renewal' })).status))

// 4. Listar y cancelar
const mine = await call('GET', '/portal/medication-requests', PT)
check('el paciente lista solo las suyas', ok(mine) && mine.data.length === 4 && mine.data.every(r => [RX1, RX2, RX3].includes(r.prescriptionId)), fmt(mine))
const other = await call('GET', '/portal/medication-requests', PT2)
check('otro paciente no ve las ajenas', ok(other) && other.data.length === 0, fmt(other))
check('otro paciente no cancela una ajena → 404', (await call('POST', `/portal/medication-requests/${r1.data?.id}/cancel`, PT2)).status === 404)
const can = await call('POST', `/portal/medication-requests/${r1.data?.id}/cancel`, PT)
check('el paciente cancela su solicitud pendiente', ok(can) && can.data?.status === 'cancelled', fmt(can))
check('cancelar de nuevo → 409', (await call('POST', `/portal/medication-requests/${r1.data?.id}/cancel`, PT)).status === 409)
check('tras cancelar puede volver a pedir la renovación', (await create(PT, RX1, 'renewal')).status === 201)

// 5. Bandeja del personal y permisos
const inbox = await call('GET', '/medication-requests?status=pending', PH)
check('farmacia ve la bandeja de pendientes con el paciente', ok(inbox) && inbox.data.length >= 3 && inbox.data.some(r => r.patientName.includes('Ana') && r.patientIdentification === '8201'), fmt(inbox))
check('facturación (sin prescription:read) → 403', (await call('GET', '/medication-requests', BL)).status === 403)
const reason = 'Control al día, se renueva en consulta'
check('enfermería (sin prescription:write) no decide renovaciones → 403', (await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, NUR, { decision: 'approved', reason })).status === 403)
check('farmacia (sin prescription:write) no decide renovaciones → 403', (await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, PH, { decision: 'approved', reason })).status === 403)
check('médico (sin dispensing:write) no decide entregas → 403', (await call('POST', `/medication-requests/${d1.data?.id}/delivery-decision`, DOC, { decision: 'approved', reason })).status === 403)
check('decisión sin motivo → 400', (await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, DOC, { decision: 'approved' })).status === 400)
check('renovación por el endpoint de entregas → 409', (await call('POST', `/medication-requests/${r2.data?.id}/delivery-decision`, PH, { decision: 'approved', reason })).status === 409)
check('decisión «dispensed» no existe para renovaciones → 400', (await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, DOC, { decision: 'dispensed', reason })).status === 400)

const rxBefore = sql(`select count(*) from prescriptions where tenant_id='${T}'`)
const ap = await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, DOC, { decision: 'approved', reason })
check('el médico aprueba la renovación con motivo', ok(ap) && ap.data?.status === 'approved' && ap.data?.resolvedBy === uid('doc@t.test') && ap.data?.resolutionReason === reason, fmt(ap))
check('aprobar la renovación NO crea una fórmula nueva', sql(`select count(*) from prescriptions where tenant_id='${T}'`) === rxBefore)
check('no se decide dos veces → 409', (await call('POST', `/medication-requests/${r2.data?.id}/renewal-decision`, DOC, { decision: 'rejected', reason })).status === 409)
check('el paciente no cancela una ya resuelta → 409', (await call('POST', `/portal/medication-requests/${r2.data?.id}/cancel`, PT)).status === 409)

// Entrega: aprobar → no se marca entregada sin dispensar → dispensar → entregada
const da = await call('POST', `/medication-requests/${d1.data?.id}/delivery-decision`, PH, { decision: 'approved', reason: 'Lista para recoger en farmacia' })
check('farmacia aprueba la entrega', ok(da) && da.data?.status === 'approved', fmt(da))
check('con una entrega aprobada no se pide otra → 409', (await create(PT, RX1, 'delivery')).status === 409)
const early = await call('POST', `/medication-requests/${d1.data?.id}/delivery-decision`, PH, { decision: 'dispensed', reason: 'Entregada en ventanilla' })
check('no se marca entregada si la fórmula no se dispensó → 409', early.status === 409, fmt(early))
check('dispensación por el flujo normal', ok(await call('POST', `/pharmacy/prescriptions/${RX1}/dispense`, PH)))
const dd = await call('POST', `/medication-requests/${d1.data?.id}/delivery-decision`, PH, { decision: 'dispensed', reason: 'Entregada en ventanilla' })
check('farmacia marca la entrega como entregada', ok(dd) && dd.data?.status === 'dispensed', fmt(dd))
const d3 = await create(PT, RX3, 'delivery')
const rej = await call('POST', `/medication-requests/${d3.data?.id}/delivery-decision`, PH, { decision: 'rejected', reason: 'Sin existencias, se avisará' })
check('farmacia rechaza una entrega con motivo', ok(rej) && rej.data?.status === 'rejected', fmt(rej))

// 6. Máquina de estados e inmutabilidad en BD
const ctxSql = `select set_config('app.tenant_id','${T}',false);`
check('BD: no se reabre una resuelta', /invalid transition/.test(sqlErr(`${ctxSql} update patient_medication_requests set status='pending', resolved_at=null, resolved_by=null where id='${r2.data?.id}'`)))
check('BD: no se cambia la fórmula de una solicitud', /only the status transition/.test(sqlErr(`${ctxSql} update patient_medication_requests set prescription_id='${RX_OLD}' where id='${d3.data?.id}'`)))
check('BD: no se borran', /cannot be deleted/.test(sqlErr(`${ctxSql} delete from patient_medication_requests where id='${d3.data?.id}'`)))
check('BD: una renovación nunca queda «dispensed»', /violates check constraint|invalid transition/.test(sqlErr(`${ctxSql} update patient_medication_requests set status='dispensed' where type='renewal' and status='pending'`)))

// 7. Aislamiento entre hospitales
const B = await setupTenant('ms', 'badmin@t.test', [['shared@t.test', ['pharmacist']]])
const bInbox = await call('GET', '/medication-requests', B.tokens['shared@t.test'])
check('otro hospital no ve la bandeja', ok(bInbox) && bInbox.data.length === 0, fmt(bInbox))
check('otro hospital no resuelve por id → 404', (await call('POST', `/medication-requests/${d3.data?.id}/delivery-decision`, B.tokens['shared@t.test'], { decision: 'dispensed', reason })).status === 404)
check('RLS: sin hospital en sesión la app no ve filas', (() => { try { return sql(`set role hospital_app; select count(*) from patient_medication_requests`).split('\n').pop() === '0' } catch { return true } })())

// 8. Avisos y auditoría
check('aviso al paciente al aprobar la renovación', sql(`select count(*) from notifications where resource_type='patient_medication_request' and resource_id='${r2.data?.id}'`) === '1')
check('aviso al paciente al aprobar y al entregar', sql(`select count(*) from notifications where resource_type='patient_medication_request' and resource_id='${d1.data?.id}'`) === '2')
check('aviso al rechazar (prioridad alta)', sql(`select priority from notifications where resource_type='patient_medication_request' and resource_id='${d3.data?.id}'`) === 'high')
check('sin aviso por la cancelación del propio paciente', sql(`select count(*) from notifications where resource_id='${r1.data?.id}'`) === '0')
const pn = await call('GET', '/portal/notifications', PT)
check('el paciente ve los avisos en el portal', ok(pn) && JSON.stringify(pn.data).includes('renovación'), fmt(pn))
check('auditoría: creación + aprobación + entrega', sql(`select string_agg(action, ',' order by timestamp) from audit_logs where resource_type='patient_medication_request' and resource_id='${d1.data?.id}'`) === 'CREATE,STATE_CHANGE,STATE_CHANGE')
check('auditoría: la cancelación queda con el paciente como actor', sql(`select count(*) from audit_logs where resource_type='patient_medication_request' and resource_id='${r1.data?.id}' and action='STATE_CHANGE' and actor_user_id='${uid('pac@t.test')}'`) === '1')
check('auditoría: lecturas de la bandeja y del portal', Number(sql(`select count(*) from audit_logs where resource_type='patient_medication_request' and action='READ'`)) >= 3)

report()
