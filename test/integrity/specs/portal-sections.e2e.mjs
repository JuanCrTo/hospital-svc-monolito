// Menú del portal filtrado: GET /portal/me/sections devuelve, solo con EXISTS y para el paciente de la
// sesión, qué secciones condicionales (facturación, autorizaciones/convenios) tienen contenido.
import { call, check, fmt, ok, report, setupTenant, sql } from '../lib.mjs'

const A = await setupTenant('ps', 'admin@t.test', [
  ['billing@t.test', ['billing_clerk']],
  ['local@t.test', ['authorization_officer']]
])
const BL = A.tokens['billing@t.test']
const AO = A.tokens['local@t.test']
const T = A.T.id

const reg = (email, identification) => call('POST', '/portal/auth/register', null, { hospitalSlug: 'ps', email, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification, firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const signIn = async email => (await call('POST', '/auth/sign-in', null, { email, password: 'Paciente#2026' })).data?.access_token
const pEmpty = (await reg('vacio@t.test', '9101')).data?.patientId
const pFull = (await reg('lleno@t.test', '9102')).data?.patientId
const pCov = (await reg('cobertura@t.test', '9103')).data?.patientId
const pDraft = (await reg('borrador@t.test', '9104')).data?.patientId
const [E, F, C, D] = await Promise.all(['vacio@t.test', 'lleno@t.test', 'cobertura@t.test', 'borrador@t.test'].map(signIn))
check('setup: pacientes del portal', [pEmpty, pFull, pCov, pDraft, E, F, C, D].every(Boolean))

const sections = token => call('GET', '/portal/me/sections', token)

// 1. Paciente sin nada: las secciones condicionales no tienen contenido
const s0 = await sections(E)
check('paciente sin nada → 200 sin facturación ni autorizaciones', ok(s0) && s0.data.billing === false && s0.data.authorizations === false && s0.data.hasCoverage === false, fmt(s0) + JSON.stringify(s0.data))

// 2. Factura en borrador no cuenta (el portal no lista borradores); emitida sí
const draft = (await call('POST', '/billing/invoices', BL, { patientId: pDraft, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: 50000 }] })).data?.id
check('setup: factura borrador', !!draft)
check('factura en borrador → facturación oculta', (await sections(D)).data?.billing === false)

const inv = (await call('POST', '/billing/invoices', BL, { patientId: pFull, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: 50000 }] })).data?.id
const issued = await call('POST', `/billing/invoices/${inv}/issue`, BL, {})
check('setup: factura emitida', ok(issued), fmt(issued))
const au = (await call('POST', '/authorizations', AO, { patientId: pFull, serviceType: 'imaging', serviceCode: '883210', serviceName: 'Resonancia', justification: 'Dolor lumbar persistente' })).data?.id
check('setup: autorización', !!au)
const s1 = await sections(F)
check('paciente con factura emitida y autorización → ambas visibles', ok(s1) && s1.data.billing === true && s1.data.authorizations === true && s1.data.hasCoverage === false, JSON.stringify(s1.data))

// 3. Cobertura activa (convenio/EPS) habilita autorizaciones aunque no haya solicitudes; inactiva no
sql(`insert into insurance_coverages (tenant_id, patient_id, provider_name, policy_number, valid_from, is_active) values ('${T}', '${pCov}', 'EPS Prueba', 'POL-PS-1', current_date, false)`)
check('cobertura inactiva → autorizaciones ocultas', (await sections(C)).data?.authorizations === false)
sql(`update insurance_coverages set is_active = true where policy_number = 'POL-PS-1'`)
const s2 = await sections(C)
check('cobertura activa → autorizaciones visibles, facturación no', s2.data?.authorizations === true && s2.data?.hasCoverage === true && s2.data?.billing === false, JSON.stringify(s2.data))

// 4. Aislamiento: el contenido de otros pacientes no se filtra
check('aislamiento: el paciente vacío sigue sin secciones tras datos de otros', ((d) => d && !d.billing && !d.authorizations && !d.hasCoverage)((await sections(E)).data))
const B = await setupTenant('pt', 'badmin@t.test', [])
const reg2 = await call('POST', '/portal/auth/register', null, { hospitalSlug: 'pt', email: 'otro@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '9102', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const O = await signIn('otro@t.test')
check('setup: paciente de otro hospital con la misma cédula', ok(reg2) && !!O, fmt(reg2))
check('aislamiento entre hospitales: misma cédula no hereda facturas/autorizaciones', ((d) => d && !d.billing && !d.authorizations)((await sections(O)).data))
check('no hay parámetros para pedir otro paciente (se ignora ?patientId)', ((d) => d && !d.billing)((await call('GET', `/portal/me/sections?patientId=${pFull}`, E)).data))

// 5. Solo pacientes del portal
check('sin token → 401', (await sections(null)).status === 401)
check('personal (facturación) → 403', (await sections(BL)).status === 403)
check('administrador del hospital → 403', (await sections(A.tokens.admin)).status === 403)

report()
