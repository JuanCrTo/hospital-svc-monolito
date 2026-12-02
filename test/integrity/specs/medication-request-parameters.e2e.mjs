// Ventanas de las solicitudes de medicamentos del portal como parámetros del hospital
// (`medication_request.delivery_window_days` / `medication_request.renewal_window_days`): defecto 30/90 sin definir, el valor
// aprobado cambia lo que se acepta al instante, valores fuera de rango no se aplican, aislamiento por hospital y aviso de tipo
// `medication` al resolver.
import { call, check, fmt, ok, receiveLot, report, rxLine, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const DELIVERY = 'medication_request.delivery_window_days'
const RENEWAL = 'medication_request.renewal_window_days'

async function hospital(slug, admin, idn) {
  const H = await setupTenant(slug, admin, [
    ['doc@t.test', ['physician']],
    ['local@t.test', ['pharmacist']],
    ['contracts@t.test', ['hospital_configurator']],
    ['dir@t.test', ['parameter_approver']]
  ])
  const DOC = H.tokens['doc@t.test'], PH = H.tokens['local@t.test']
  const reg = await call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email: `pac.${slug}@t.test`, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: idn, firstname: 'Ana', middlename: 'B', lastname: 'Ruiz', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
  const PT = (await call('POST', '/auth/sign-in', null, { email: `pac.${slug}@t.test`, password: 'Paciente#2026' })).data?.access_token
  const MED = (await call('POST', '/pharmacy/medications', PH, { code: 'MET', name: 'Metformina 850 mg', activeIngredient: 'Metformina', concentration: '850 mg', unitOfMeasure: 'tableta' })).data?.id
  await receiveLot(PH, MED, `L-${slug}`, '2030-01-01', 200)
  const E = (await call('POST', '/clinical/encounters', DOC, { patientId: reg.data?.patientId, providerId: uid('doc@t.test') })).data?.id
  const rx = async days => {
    const id = (await call('POST', '/pharmacy/prescriptions', DOC, { encounterId: E, lines: [rxLine(MED, 2)], duplicateTherapyReason: 'Fórmulas sucesivas del mismo tratamiento crónico (prueba)' })).data?.id
    sql(`select set_config('app.tenant_id','${H.T.id}',false); set session_replication_role = replica; update prescriptions set created_at = now() - interval '${days} days' where id='${id}'`)
    return id
  }
  return { H, T: H.T.id, DOC, PH, PT, CFG: H.tokens['contracts@t.test'], AP: H.tokens['dir@t.test'], rx, ok: !!PT && !!MED && !!E }
}

const A = await hospital('mwa', 'admin@t.test', '8301')
const B = await hospital('mwb', 'badmin@t.test', '8302')
check('setup: dos hospitales con paciente, médico, farmacia, configurador y aprobador', A.ok && B.ok)

const create = (h, prescriptionId, type) => call('POST', '/portal/medication-requests', h.PT, { prescriptionId, type })
const windows = h => call('GET', '/portal/medication-requests/windows', h.PT)

// 1. Sin parámetros definidos → defectos 30/90
const w0 = await windows(A)
check('sin definir: ventanas por defecto 30/90', ok(w0) && w0.data.deliveryWindowDays === 30 && w0.data.renewalWindowDays === 90, fmt(w0))
check('el personal no usa el endpoint del portal', [401, 403].includes((await call('GET', '/portal/medication-requests/windows', A.DOC)).status))

// 2. Entrega: parámetro sensible (cambio con aprobación de otra persona)
const dDel = await call('POST', '/parameters/definitions', A.CFG, { code: DELIVERY, name: 'Ventana de entrega (días)', valueType: 'int', minValue: 1, maxValue: 180, isSensitive: true })
check('se define el parámetro de entrega (sensible, 1..180)', ok(dDel), fmt(dDel))
const propose = async (value, reason) => {
  const r = await call('POST', `/parameters/definitions/${dDel.data.id}/change-requests`, A.CFG, { value, reason })
  const a = await call('POST', `/parameters/change-requests/${r.data?.id}/approve`, A.AP, { note: 'Aprobado' })
  return ok(r) && ok(a)
}
check('fuera de rango (500) → rechazado por la BD', (await call('POST', `/parameters/definitions/${dDel.data.id}/change-requests`, A.CFG, { value: 500, reason: 'x' })).status === 409)
const RX20 = await A.rx(20), RX20b = await A.rx(20)
const pend = await call('POST', `/parameters/definitions/${dDel.data.id}/change-requests`, A.CFG, { value: 15, reason: 'Política de dispensación 2027' })
check('propuesta pendiente: aún no aplica (ventana 30)', ok(pend) && (await windows(A)).data?.deliveryWindowDays === 30)
const apr = await call('POST', `/parameters/change-requests/${pend.data?.id}/approve`, A.AP, { note: 'De acuerdo' })
check('aprobada la ventana de entrega de 15 días', ok(apr), fmt(apr))
check('el portal ve la ventana nueva al instante (caché invalidada)', (await windows(A)).data?.deliveryWindowDays === 15)
const late = await create(A, RX20, 'delivery')
check('entrega de fórmula de 20 días con ventana 15 → 409', late.status === 409 && /15 days/.test(late.message ?? JSON.stringify(late)), fmt(late))
check('se vuelve a 30 con aprobación', await propose(30, 'Se restablece la vigencia habitual'))
const d20 = await create(A, RX20, 'delivery')
check('entrega de fórmula de 20 días con ventana 30 → 201', d20.status === 201 && d20.data?.status === 'pending', fmt(d20))

// 3. Renovación: parámetro no sensible; valor fuera de rango del sistema → se usa el defecto
const dRen = await call('POST', '/parameters/definitions', A.CFG, { code: RENEWAL, name: 'Ventana de renovación (días)', valueType: 'int' })
const setRen = v => call('PUT', `/parameters/definitions/${dRen.data?.id}/value`, A.CFG, { value: v, reason: 'Ajuste de la ventana de renovación' })
check('valor 0 (sin límites en la definición) → el sistema usa el defecto 90', ok(await setRen(0)) && (await windows(A)).data?.renewalWindowDays === 90)
const RX60 = await A.rx(60)
check('ventana de renovación 40', ok(await setRen(40)) && (await windows(A)).data?.renewalWindowDays === 40)
check('renovación de fórmula de 60 días con ventana 40 → 409', (await create(A, RX60, 'renewal')).status === 409)
check('ventana de renovación 70', ok(await setRen(70)))
const r60 = await create(A, RX60, 'renewal')
check('renovación de fórmula de 60 días con ventana 70 → 201', r60.status === 201, fmt(r60))

// 4. Aislamiento: el otro hospital mantiene sus defectos
const wb = await windows(B)
check('otro hospital: ventanas por defecto 30/90', ok(wb) && wb.data.deliveryWindowDays === 30 && wb.data.renewalWindowDays === 90, fmt(wb))
check('se baja la entrega de A a 15', await propose(15, 'Política más estricta'))
const BRX = await B.rx(20)
const bd = await create(B, BRX, 'delivery')
check('hospital B acepta la entrega a 20 días (no le afecta el parámetro de A)', bd.status === 201, fmt(bd))
check('hospital A rechaza otra fórmula de 20 días', (await create(A, RX20b, 'delivery')).status === 409)
check('B no ve la definición de A', ok(await call('GET', '/parameters/definitions', B.CFG)) && (await call('GET', '/parameters/definitions', B.CFG)).data.total === 0)

// 5. Aviso de tipo «medication»
const res = await call('POST', `/medication-requests/${r60.data?.id}/renewal-decision`, A.DOC, { decision: 'approved', reason: 'Se renueva en la próxima consulta' })
check('el médico aprueba la renovación', ok(res), fmt(res))
check('BD: el aviso se guarda con tipo medication', sql(`select type from notifications where resource_type='patient_medication_request' and resource_id='${r60.data?.id}'`) === 'medication')
const pn = await call('GET', '/portal/notifications', A.PT)
check('el paciente ve el aviso con tipo medication en el portal', ok(pn) && JSON.stringify(pn.data).includes('"type":"medication"'), fmt(pn))
check('BD: el CHECK admite medication y sigue rechazando tipos desconocidos', /chk_notifications_type/.test(sqlErr(`insert into notifications (tenant_id, recipient_user_id, patient_id, type, title, body) select tenant_id, recipient_user_id, patient_id, 'otro', 'x', 'x' from notifications limit 1`)))

report()
