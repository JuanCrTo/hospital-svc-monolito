// Fase 3 · 8.5–8.7: cuenta al pagador con precios del convenio, copago del paciente, autorizaciones exigidas y consumidas.
import { call, check, day, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('ib', 'admin@t.test', [
  ['contracts@t.test', ['contracts_manager']],
  ['billing@t.test', ['billing_clerk']],
  ['auditor@t.test', ['authorization_officer']],
  ['claims@t.test', ['claims_auditor']]
])
const C = tokens['contracts@t.test'], BL = tokens['billing@t.test'], AO = tokens['auditor@t.test'], CL = tokens['claims@t.test'], A = tokens.admin

// ── Pagador, convenio y tarifas ───────────────────────────────────
const PY = (await call('POST', '/payers', C, { code: 'eps01', nit: '800088702', verificationDigit: '2', name: 'EPS Uno', type: 'eps_contributivo', regime: 'contributivo' })).data?.id
const AG = (await call('POST', '/agreements', C, { code: 'CONV-IB', name: 'Evento EPS Uno', payerId: PY, modality: 'evento', regime: 'contributivo', validFrom: day(-30), validTo: day(300), baseManual: 'soat' })).data?.id
await call('PUT', `/agreements/${AG}/tariffs`, C, { lines: [
  { serviceCode: '890201', codeSystem: 'cups', description: 'Consulta medicina general', serviceType: 'consulta', agreedValue: 50000 },
  { serviceCode: '881201', codeSystem: 'cups', description: 'Ecografía abdominal', serviceType: 'procedimiento', agreedValue: 120000, requiresAuthorization: true, maxQuantity: 2 }
] })
check('agreement active with tariffs', ok(await call('POST', `/agreements/${AG}/activate`, C, {})))
await call('POST', '/billing/copay-rules', C, { regime: 'contributivo', affiliateType: 'cotizante', incomeLevel: 'A', serviceType: 'consulta', kind: 'cuota_moderadora', fixedAmount: 4900, validFrom: day(-30) })
const cr = await call('POST', '/billing/copay-rules', C, { regime: 'contributivo', serviceType: 'procedimiento', kind: 'copago', percent: 10, maxPerEvent: 10000, validFrom: day(-30) })
check('copay rules created by contracts', ok(cr), fmt(cr))
check('billing clerk cannot create copay rules (403)', (await call('POST', '/billing/copay-rules', BL, { regime: 'contributivo', kind: 'exento', validFrom: day(-1) })).status === 403)

// ── Paciente asegurado ─────────────────────────────────────────────
const patient = async ident => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: ident, firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x', insuranceCoverages: [{ providerName: 'EPS Uno', policyNumber: `POL-${ident}`, validFrom: day(-60) }] })).data?.id
const pid = await patient('6100')
const COV = sql(`select id from insurance_coverages where patient_id='${pid}'`)
await call('PATCH', `/payers/coverages/${COV}`, C, { payerId: PY })
const insured = (lines, extra = {}, p = pid, cov = COV) => call('POST', '/billing/invoices/insured', BL, { patientId: p, insuranceCoverageId: cov, lines, ...extra })
const noAff = await insured([{ serviceCode: '890201', quantity: 1 }])
check('coverage without affiliation (regime) → 409', noAff.status === 409 && /affiliation/.test(noAff.message ?? ''), fmt(noAff))
check('affiliation registered', ok(await call('PATCH', `/billing/coverages/${COV}/affiliation`, C, { regime: 'contributivo', affiliateType: 'cotizante', incomeLevel: 'A' })))

// ── 8.5 + 8.6: cuenta al pagador + cuota moderadora ───────────────
const acc = await insured([{ serviceCode: '890201', quantity: 1 }])
check('insured account created', ok(acc) && acc.data?.payerInvoiceId && acc.data?.patientInvoiceId, fmt(acc))
const inv = id => sql(`select bill_to||'|'||coalesce(payer_id::text,'-')||'|'||total||'|'||discount_total||'|'||(account_group_id is not null)::text from invoices where id='${id}'`)
check('payer account: agreed price 50000 minus the patient share 4900', inv(acc.data.payerInvoiceId) === `payer|${PY}|45100.00|4900.00|true`, inv(acc.data.payerInvoiceId))
check('patient invoice: only the cuota moderadora (4900)', inv(acc.data.patientInvoiceId) === `patient|-|4900.00|0.00|true`, inv(acc.data.patientInvoiceId))
check('both invoices share the same account group', sql(`select count(distinct account_group_id) from invoices where id in ('${acc.data.payerInvoiceId}','${acc.data.patientInvoiceId}')`) === '1')

// La pantalla de facturación a asegurados necesita ver a quién se cobra y la afiliación de la cobertura.
const payerView = await call('GET', `/billing/invoices/${acc.data.payerInvoiceId}`, BL)
const patientView = await call('GET', `/billing/invoices/${acc.data.patientInvoiceId}`, BL)
check('invoice responses expose billTo, payerId and accountGroupId', ok(payerView) && payerView.data.billTo === 'payer' && payerView.data.payerId === PY && !!payerView.data.accountGroupId && patientView.data?.billTo === 'patient' && patientView.data?.accountGroupId === payerView.data.accountGroupId, fmt(payerView))
const patientView2 = await call('GET', `/patients/${pid}`, BL)
const covView = patientView2.data?.insuranceCoverages?.find(c => c.id === COV)
check('patient response exposes the coverage payer and affiliation', ok(patientView2) && covView?.payerId === PY && !!covView?.regime, fmt(patientView2))
check('payer line keeps agreed price and patient share', sql(`select agreed_price||'|'||patient_share from invoice_lines where invoice_id='${acc.data.payerInvoiceId}'`) === '50000.00|4900.00')
const ov1 = await insured([{ serviceCode: '890201', quantity: 1, unitPrice: 65000 }])
check('price different from the agreement without reason → 409', ov1.status === 409 && /priceOverrideReason/.test(ov1.message ?? ''), fmt(ov1))
const ov2 = await insured([{ serviceCode: '890201', quantity: 1, unitPrice: 65000, priceOverrideReason: 'Consulta prolongada autorizada por auditoría médica' }])
check('justified price override accepted and audited', ok(ov2) && sql(`select after_summary->'priceOverrides'->0->>'serviceCode' from audit_logs where resource_type='insured_account' and resource_id='${ov2.data.payerInvoiceId}'`) === '890201', fmt(ov2))
check('service without an agreed tariff → 409', (await insured([{ serviceCode: '999999', quantity: 1 }])).status === 409)
check('quantity above the agreed maximum → 409', (await insured([{ serviceCode: '881201', quantity: 3 }])).status === 409)
check('editing lines of an insured account → 409', (await call('PATCH', `/billing/invoices/${acc.data.payerInvoiceId}`, BL, { lines: [{ serviceCode: '890201', description: 'x', quantity: 1, unitPrice: 1 }] })).status === 409)
check('the old free-price endpoint refuses insured invoices (400)', (await call('POST', '/billing/invoices', BL, { patientId: pid, insuranceCoverageId: COV, lines: [{ serviceCode: '890201', description: 'x', quantity: 1, unitPrice: 1 }] })).status === 400)

// ── 8.7: autorizaciones ────────────────────────────────────────────
check('service that needs prior authorization without it → 409', (await insured([{ serviceCode: '881201', quantity: 1 }])).status === 409)
const requestAuth = async (qty = 1, code = '881201') => (await call('POST', '/authorizations', A, { patientId: pid, serviceType: 'imaging', serviceCode: code, serviceName: 'Ecografía abdominal', quantity: qty, justification: 'Dolor abdominal persistente, descartar colelitiasis', insuranceCoverageId: COV })).data?.id
const approve = (id, qty = 1) => call('POST', `/authorizations/${id}/approve`, AO, { authorizationCode: `AUT-${id.slice(0, 6)}`, validFrom: day(-1), validTo: day(30), approvedQuantity: qty })
const AU1 = await requestAuth()
check('authorization still pending → 409', (await insured([{ serviceCode: '881201', quantity: 1, authorizationId: AU1 }])).status === 409)
check('authorization approved by the authorization officer', ok(await approve(AU1)))
const wrongCode = await requestAuth(1, '890201')
await approve(wrongCode)
check('authorization for a different service → 409', (await insured([{ serviceCode: '881201', quantity: 1, authorizationId: wrongCode }])).status === 409)
const acc2 = await insured([{ serviceCode: '881201', quantity: 1, authorizationId: AU1 }])
check('authorized procedure billed; copago 10% (12000) capped at 10000', ok(acc2) && inv(acc2.data?.patientInvoiceId) === 'patient|-|10000.00|0.00|true' && inv(acc2.data?.payerInvoiceId) === `payer|${PY}|110000.00|10000.00|true`, `${fmt(acc2)} ${inv(acc2.data?.payerInvoiceId)}`)
check('issuing the payer account consumes the authorization', ok(await call('POST', `/billing/invoices/${acc2.data.payerInvoiceId}/issue`, BL)) && sql(`select status||'|'||consumed_quantity from service_authorizations where id='${AU1}'`) === 'consumed|1')
check('a consumed authorization cannot be used again → 409', (await insured([{ serviceCode: '881201', quantity: 1, authorizationId: AU1 }])).status === 409)
const AU2 = await requestAuth()
await approve(AU2)
const d1 = await insured([{ serviceCode: '881201', quantity: 1, authorizationId: AU2 }])
const d2 = await insured([{ serviceCode: '881201', quantity: 1, authorizationId: AU2 }])
const race = await Promise.all([call('POST', `/billing/invoices/${d1.data?.payerInvoiceId}/issue`, BL), call('POST', `/billing/invoices/${d2.data?.payerInvoiceId}/issue`, BL)])
check('two accounts compete for the last authorized unit: only one is issued', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 1 && sql(`select consumed_quantity from service_authorizations where id='${AU2}'`) === '1', race.map(fmt).join(' | '))
const AU3 = await requestAuth()
const decide = await Promise.all([approve(AU3), call('POST', `/authorizations/${AU3}/reject`, AO, { reason: 'No cumple criterios de pertinencia' })])
check('approve vs reject at the same time → exactly one decision', decide.filter(ok).length === 1 && decide.filter(r => r.status === 409).length === 1, decide.map(fmt).join(' | '))

// ── Portal: el paciente solo ve lo que debe él ─────────────────────
await call('POST', '/portal/auth/register', null, { hospitalSlug: 'ib', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: '6200', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
const ppid = sql(`select id from patients where identification='6200'`)
const pcov = sql(`select set_config('app.tenant_id','${T.id}',false); insert into insurance_coverages (tenant_id, patient_id, payer_id, provider_name, policy_number, valid_from, regime, affiliate_type, income_level) values ('${T.id}','${ppid}','${PY}','EPS Uno','POL-6200','${day(-60)}','contributivo','cotizante','A') returning id`).match(/[0-9a-f-]{36}/g).filter(v => v !== T.id).pop()
const pacc = await insured([{ serviceCode: '890201', quantity: 1 }], {}, ppid, pcov)
await call('POST', `/billing/invoices/${pacc.data?.payerInvoiceId}/issue`, BL)
await call('POST', `/billing/invoices/${pacc.data?.patientInvoiceId}/issue`, BL)
const PTK = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
const portalList = await call('GET', '/portal/billing/invoices', PTK)
check('portal lists only the patient invoice (not the EPS account)', ok(portalList) && portalList.data.length === 1 && portalList.data[0].id === pacc.data.patientInvoiceId, fmt(portalList))
check('portal cannot open the EPS account (404)', (await call('GET', `/portal/billing/invoices/${pacc.data.payerInvoiceId}`, PTK)).status === 404)
const summary = await call('GET', '/portal/billing/summary', PTK)
check('portal balance shows only the patient share (4900)', ok(summary) && summary.data?.outstandingBalance === 4900, fmt(summary))

// ── Radicación: solo cuentas de ese pagador ────────────────────────
const fil1 = await call('POST', '/claims-audit/filings', CL, { payerId: PY, invoiceIds: [pacc.data.patientInvoiceId] })
check('a patient invoice cannot be filed to the payer → 400', fil1.status === 400, fmt(fil1))
const fil2 = await call('POST', '/claims-audit/filings', CL, { payerId: PY, invoiceIds: [pacc.data.payerInvoiceId] })
check('the payer account can be filed', ok(fil2), fmt(fil2))
const blocked = await call('POST', `/billing/invoices/${pacc.data.payerInvoiceId}/credit-notes`, BL, { reason: 'Intento de acreditar una cuenta radicada' })
check('a filed account cannot be credited (409)', blocked.status === 409 && /claim filing/.test(blocked.message ?? ''), fmt(blocked))

// ── Garantías en BD ────────────────────────────────────────────────
check('DB: a payer invoice needs payer and agreement', /chk_invoices_payer_required/.test(sqlErr(`update invoices set bill_to='payer' where id='${acc.data.patientInvoiceId}'`)))
check('DB: authorization consumption never exceeds the approved quantity', /chk_service_authorizations_consumed/.test(sqlErr(`update service_authorizations set consumed_quantity=5 where id='${AU2}'`)))
check('DB: line priced off-agreement needs a reason', /chk_invoice_lines_override/.test(sqlErr(`insert into invoice_lines (tenant_id, invoice_id, position, service_code, description, quantity, unit_price, total, agreed_price) select tenant_id, id, 9, '890201', 'x', 1, 1, 1, 50000 from invoices where id='${acc.data.payerInvoiceId}'`)))
void F1
report()
