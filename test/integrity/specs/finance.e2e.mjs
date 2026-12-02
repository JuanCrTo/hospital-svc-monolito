// Fase 3 · ciclo financiero: pagadores (EPS), convenios y tarifas, cotizador, radicación, permisos y atomicidad del flujo.
import { call, check, day, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const { T, tokens } = await setupTenant('fn', 'admin@t.test', [
  ['contracts@t.test', ['contracts_manager']],
  ['billing@t.test', ['billing_clerk']],
  ['claims@t.test', ['claims_auditor']],
  ['auditor@t.test', ['quality_auditor']]
])
const C = tokens['contracts@t.test'], BL = tokens['billing@t.test'], CL = tokens['claims@t.test'], AU = tokens['auditor@t.test'], A = tokens.admin

// ── Pagadores ─────────────────────────────────────────────────────
const badDv = await call('POST', '/payers', C, { code: 'eps001', nit: '800088702', verificationDigit: '1', name: 'Salud Total EPS', type: 'eps_contributivo' })
check('NIT with wrong verification digit → 400', badDv.status === 400, fmt(badDv))
const payer = await call('POST', '/payers', C, { code: 'eps001', nit: '800088702', verificationDigit: '2', name: 'Salud Total EPS', type: 'eps_contributivo', regime: 'contributivo', paymentTermDays: 30 })
check('payer created (code normalized to upper case)', ok(payer) && payer.data?.code === 'EPS001', fmt(payer))
const PY = payer.data?.id
check('duplicate payer code → 409', (await call('POST', '/payers', C, { code: 'EPS001', nit: '900156264', name: 'X', type: 'otro' })).status === 409)
check('billing clerk cannot write payers (403)', (await call('POST', '/payers', BL, { code: 'P2', nit: '900156264', name: 'X', type: 'otro' })).status === 403)

// ── Convenios ─────────────────────────────────────────────────────
const agBody = (code, from, to) => ({ code, name: `Evento ${code}`, payerId: PY, modality: 'evento', regime: 'contributivo', validFrom: from, validTo: to, baseManual: 'soat', manualAdjustmentPercent: -10 })
const ag = await call('POST', '/agreements', C, agBody('CONV-1', day(-10), day(60)))
check('agreement created as draft', ok(ag) && ag.data?.status === 'borrador', fmt(ag))
const AG = ag.data?.id
check('validTo before validFrom → 400', (await call('POST', '/agreements', C, agBody('CONV-BAD', day(10), day(1)))).status === 400)
const dupLines = await call('PUT', `/agreements/${AG}/tariffs`, C, { lines: [
  { serviceCode: '890201', codeSystem: 'cups', description: 'Consulta', serviceType: 'consulta', agreedValue: 50000 },
  { serviceCode: '890201', codeSystem: 'cups', description: 'Consulta', serviceType: 'consulta', agreedValue: 60000 }
] })
check('duplicated service code in one tariff upload → 400', dupLines.status === 400, fmt(dupLines))
const tariffs = await call('PUT', `/agreements/${AG}/tariffs`, C, { lines: [{ serviceCode: '890201', codeSystem: 'cups', description: 'Consulta de medicina general', serviceType: 'consulta', agreedValue: 52000 }] })
check('tariffs loaded', ok(tariffs), fmt(tariffs))
const act = await call('POST', `/agreements/${AG}/activate`, C, {})
check('agreement activated', ok(act) && act.data?.status === 'vigente', fmt(act))
const ag2 = await call('POST', '/agreements', C, agBody('CONV-2', day(0), day(30)))
const overlap = await call('POST', `/agreements/${ag2.data?.id}/activate`, C, {})
check('a second active agreement overlapping the same payer/modality/period is rejected (409)', overlap.status === 409, fmt(overlap))
const q = await call('GET', `/agreements/quote?payerId=${PY}&serviceCode=890201`, BL)
check('quote returns the agreed tariff for the service', ok(q) && JSON.stringify(q.data).includes('52000'), `${fmt(q)} ${JSON.stringify(q.data)?.slice(0, 200)}`)
const termination = await Promise.all([call('POST', `/agreements/${AG}/suspend`, C, { reason: 'Revisión de tarifas' }), call('POST', `/agreements/${AG}/terminate`, C, { reason: 'Fin de la relación' })])
check('suspend vs terminate at the same time: both serialize, no 500', termination.every(r => r.status < 500), termination.map(fmt).join(' | '))
check('agreement status is coherent after the race', ['suspendido', 'terminado'].includes(sql(`select status from agreements where id='${AG}'`)))
check('agreement state changes audited', Number(sql(`select count(*) from audit_logs where resource_type='agreement' and resource_id='${AG}' and action='STATE_CHANGE'`)) >= 2)

// ── Radicación y anulación de facturas ────────────────────────────
const pid = (await call('POST', '/patients', A, { identificationType: 'cedula', identification: '3131', firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data?.id
const inv = (await call('POST', '/billing/invoices', BL, { patientId: pid, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: 52000 }] })).data?.id
await call('POST', `/billing/invoices/${inv}/issue`, BL)
// Las cuentas a la EPS se radican desde el flujo de asegurados (ver insured-billing); una factura particular no.
const filing = await call('POST', '/claims-audit/filings', CL, { payerId: PY, invoiceIds: [inv] })
check('a private (patient) invoice cannot be filed to a payer → 400', filing.status === 400 && /Only accounts billed to this payer/.test(filing.message ?? ''), fmt(filing))
check('claims auditor cannot issue invoices (403)', (await call('POST', `/billing/invoices/${inv}/issue`, CL)).status === 403)
void T
void sqlErr
report()
