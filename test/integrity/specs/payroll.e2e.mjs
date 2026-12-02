// Nómina y gestión básica de personal: contratos versionados, parámetros, liquidación exacta, inmutabilidad, separación de funciones.
import { call as call0, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

// El servidor cierra conexiones inactivas (keep-alive) mientras corren las consultas SQL: se reintenta una vez si el socket llegó cerrado.
const call = async (...args) => { try { return await call0(...args) } catch { return await call0(...args) } }
const { T, tokens } = await setupTenant('pay', 'admin@t.test', [
  ['doc@t.test', ['hr_manager']], ['dir@t.test', ['payroll_approver']], ['cashier@t.test', ['payroll_treasury']],
  ['local@t.test', ['nurse']], ['shared@t.test', ['nurse']]
])
const A = tokens.admin, HR = tokens['doc@t.test'], AP = tokens['dir@t.test'], TR = tokens['cashier@t.test'], U1 = tokens['local@t.test'], U2 = tokens['shared@t.test']
const T2 = await setupTenant('pay2', 'badmin@t.test', [])
const B2 = T2.tokens.admin
const ctx = `select set_config('app.tenant_id','${T.id}',false);`

const PARAMS = {
  minimumWage: 1000000, transportAllowance: 100000, transportCapSmmv: 2, monthlyHours: 240,
  healthEmployeeRate: 4, pensionEmployeeRate: 4, healthEmployerRate: 8.5, pensionEmployerRate: 12,
  arlRateClass1: 0.5, arlRateClass2: 1, arlRateClass3: 2, arlRateClass4: 3, arlRateClass5: 5,
  compensationFundRate: 4, icbfRate: 3, senaRate: 2, severanceRate: 8.33, severanceInterestRate: 12, bonusRate: 8.33, vacationRate: 4.17,
  solidarityRate: 1, solidarityThresholdSmmv: 4, contributionCapSmmv: 25, integralBasePercent: 70, sickLeavePayPct: 66.67, parentalLeavePayPct: 100,
  vacationDaysPerYear: 15, extraDaySurcharge: 25, extraNightSurcharge: 75, nightSurcharge: 35, sundaySurcharge: 80, extraSundayDaySurcharge: 105, extraSundayNightSurcharge: 155
}

// ── Parámetros ───────────────────────────────────────────────────
check('parameters need payroll:config (approver → 403)', (await call('PUT', '/payroll/parameters/2026', AP, PARAMS)).status === 403)
check('percentage above 100 → 400', (await call('PUT', '/payroll/parameters/2026', HR, { ...PARAMS, healthEmployeeRate: 101 })).status === 400)
check('negative value → 400', (await call('PUT', '/payroll/parameters/2026', HR, { ...PARAMS, minimumWage: -1 })).status === 400)
check('missing field → 400', (await call('PUT', '/payroll/parameters/2026', HR, { minimumWage: 1 })).status === 400)
check('no seeded parameters', Number(sql(`select count(*) from payroll_parameters where tenant_id='${T.id}'`)) === 0)

const emp = async (n, extra = {}) => (await call('POST', '/employees', HR, { documentType: 'CC', documentNumber: `5000${n}`, firstName: `Emp${n}`, lastName: `Prueba${n}`, positionTitle: 'Enfermera', contractType: 'termino_indefinido', hireDate: '2026-01-01', workSchedule: 'tiempo_completo', ...extra })).data
const eA = await emp(1), eB = await emp(2), eD = await emp(3)
await call('POST', `/employees/${eA.id}/user`, HR, { userId: uid('local@t.test') })
await call('POST', `/employees/${eB.id}/user`, HR, { userId: uid('shared@t.test') })
const mk = (e, o = {}) => call('POST', '/payroll/contracts', HR, { employeeId: e.id, contractType: 'termino_indefinido', salaryType: 'ordinario', startDate: '2026-01-01', arlRiskClass: 1, baseSalary: 1500000, ...o })

// ── Contratos y salarios versionados ─────────────────────────────
check('contracts need payroll:write (cashier → 403)', (await call('POST', '/payroll/contracts', TR, { employeeId: eA.id })).status === 403)
const cA = await mk(eA)
check('contract created with initial salary version', ok(cA) && cA.data.salaryHistory?.length === 1, fmt(cA))
check('overlapping contract → 409 (EXCLUDE)', (await mk(eA, { startDate: '2026-06-01' })).status === 409)
check('fixed-term without endDate → 400', (await mk(eB, { contractType: 'termino_fijo' })).status === 400)
const cB = await mk(eB, { baseSalary: 3000000 })
const cD = await mk(eD, { contractType: 'prestacion_servicios', baseSalary: 5000000 })
const cA2 = await call('POST', `/payroll/contracts/${cA.data.id}/salary-changes`, HR, { baseSalary: 1800000, effectiveFrom: '2027-01-01', reason: 'Incremento anual' })
check('salary change adds a version (no overwrite)', ok(cA2) && cA2.data.salaryHistory.length === 2 && cA2.data.salaryHistory[0].baseSalary === 1500000, fmt(cA2))
check('backdated salary version → 409', (await call('POST', `/payroll/contracts/${cA.data.id}/salary-changes`, HR, { baseSalary: 1, effectiveFrom: '2026-05-01', reason: 'Intento retroactivo' })).status === 409)
check('DB: salary versions are immutable', /append-only|immutable|cannot/i.test(sqlErr(`${ctx} update employee_contract_salaries set base_salary=1 where contract_id='${cA.data.id}'`)))
check('DB: contract salary cannot be rewritten', /Only the end date/.test(sqlErr(`${ctx} update employee_contracts set arl_risk_class=2 where id='${cA.data.id}'`)))
check('DB: overlapping contract via SQL blocked', /ex_employee_contracts_overlap/.test(sqlErr(`${ctx} insert into employee_contracts (tenant_id,employee_id,contract_type,salary_type,start_date,position_title,arl_risk_class,created_by) values ('${T.id}','${eA.id}','termino_indefinido','ordinario','2026-03-01','x',1,'${uid('doc@t.test')}')`)))
check('contract read audited', Number(sql(`select count(*) from audit_logs where resource_type='employee_contract' and action='READ'`)) === 0 && ok(await call('GET', `/payroll/contracts/${cA.data.id}`, HR)) && Number(sql(`select count(*) from audit_logs where resource_type='employee_contract' and action='READ'`)) === 1)
check('salary read needs payroll:read (nurse → 403)', (await call('GET', '/payroll/contracts', U1)).status === 403)

// ── Periodo sin parámetros ───────────────────────────────────────
const p27 = await call('POST', '/payroll/periods', HR, { periodType: 'mensual', periodStart: '2027-02-01', periodEnd: '2027-02-28' })
const l27 = await call('POST', `/payroll/periods/${p27.data?.id}/liquidate`, HR)
check('missing parameters for the year → 422 with clear message', l27.status === 422 && /not configured/.test(l27.message ?? ''), fmt(l27))
check('period number is consecutive', /^NOM-2027-000001$/.test(p27.data?.number ?? ''), fmt(p27))
check('PUT parameters ok', ok(await call('PUT', '/payroll/parameters/2026', HR, PARAMS)))
check('parameters can be edited while no period is liquidated', ok(await call('PUT', '/payroll/parameters/2026', HR, { ...PARAMS, icbfRate: 3 })))

// ── Periodos ─────────────────────────────────────────────────────
const nov = (await call('POST', '/payroll/periods', HR, { periodType: 'mensual', periodStart: '2026-11-01', periodEnd: '2026-11-30' })).data
check('overlapping period of the same type → 409', (await call('POST', '/payroll/periods', HR, { periodType: 'mensual', periodStart: '2026-11-15', periodEnd: '2026-12-10' })).status === 409)
check('fortnight in the same month is a different type → ok', ok(await call('POST', '/payroll/periods', HR, { periodType: 'quincenal', periodStart: '2026-11-01', periodEnd: '2026-11-15' })))
check('period spanning two years → 400', (await call('POST', '/payroll/periods', HR, { periodType: 'mensual', periodStart: '2026-12-15', periodEnd: '2027-01-10' })).status === 400)
check('DB: period overlap via SQL blocked', /ex_payroll_periods_overlap/.test(sqlErr(`${ctx} insert into payroll_periods (tenant_id,number,period_type,period_start,period_end,created_by) values ('${T.id}','X-1','mensual','2026-11-20','2026-11-25','${uid('doc@t.test')}')`)))

// Novedades: licencia no remunerada de B (5 días) y vacaciones de A
check('unpaid leave novelty', ok(await call('POST', `/employees/${eB.id}/novelties`, HR, { type: 'licencia', leaveType: 'no_remunerada', startDate: '2026-11-10', endDate: '2026-11-14' })))
check('vacation novelty', ok(await call('POST', `/employees/${eA.id}/novelties`, HR, { type: 'vacaciones', startDate: '2026-03-02', endDate: '2026-03-06' })))
await call('POST', `/employees/${eA.id}/novelties`, HR, { type: 'reintegro' })

// Conceptos de entrada
const inp = (e, b) => call('POST', `/payroll/periods/${nov.id}/inputs`, HR, { employeeId: e.id, ...b })
check('hours concept with amount → 400', (await inp(eB, { conceptType: 'hora_extra_diurna', hours: 10, amount: 5 })).status === 400)
check('input for employee without payable contract → 409', (await inp(eD, { conceptType: 'bonificacion_salarial', amount: 1000 })).status === 409)
check('extra hours input', ok(await inp(eB, { conceptType: 'hora_extra_diurna', hours: 10 })))
check('non-salary bonus input', ok(await inp(eB, { conceptType: 'bonificacion_no_salarial', amount: 200000 })))
check('libranza input', ok(await inp(eB, { conceptType: 'libranza', amount: 100000 })))
const wrong = await inp(eB, { conceptType: 'otra_deduccion', amount: 5 })
check('input can be voided in draft', ok(await call('POST', `/payroll/inputs/${wrong.data.id}/void`, HR, { reason: 'Registrada por error' })))
check('DB: inputs cannot be deleted', /cannot be deleted/.test(sqlErr(`${ctx} delete from payroll_inputs where id='${wrong.data.id}'`)))

// ── Liquidación concurrente ──────────────────────────────────────
const race = await Promise.all([call('POST', `/payroll/periods/${nov.id}/liquidate`, HR), call('POST', `/payroll/periods/${nov.id}/liquidate`, HR)])
check('two simultaneous liquidations → one 200, one 409', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 1, race.map(fmt).join(' | '))
check('exactly 2 receipts (contract-for-services excluded)', Number(sql(`select count(*) from payroll_receipts where period_id='${nov.id}'`)) === 2)
const line = (e, code) => sql(`select l.amount from payroll_lines l join payroll_receipts r on r.id=l.receipt_id where r.period_id='${nov.id}' and r.employee_id='${e.id}' and l.concept_code='${code}'`)
const rc = (e, col) => sql(`select ${col} from payroll_receipts where period_id='${nov.id}' and employee_id='${e.id}'`)
// A: 1.500.000 + transporte 100.000
check('A: salary, transport', line(eA, 'SALARIO') === '1500000.00' && line(eA, 'AUXILIO_TRANSPORTE') === '100000.00')
check('A: employee deductions 60.000 + 60.000', line(eA, 'SALUD_EMPLEADO') === '60000.00' && line(eA, 'PENSION_EMPLEADO') === '60000.00')
check('A: net = 1.480.000', rc(eA, 'total_earned||\'|\'||total_deductions||\'|\'||net_pay') === '1600000.00|120000.00|1480000.00', rc(eA, 'net_pay'))
check('A: employer contributions 450.000', rc(eA, 'total_employer_contributions') === '450000.00', rc(eA, 'total_employer_contributions'))
check('A: provisions 345.103,60', rc(eA, 'total_provisions') === '345103.60', rc(eA, 'total_provisions'))
// B: 25 días de 3.000.000 + extras 156.250 + bono 200.000; sin transporte
check('B: prorated salary (25/30)', line(eB, 'SALARIO') === '2500000.00' && rc(eB, 'days_unpaid') === '5.00')
check('B: extra hours 10 × 12.500 × 1,25 = 156.250', line(eB, 'HORA_EXTRA_DIURNA') === '156250.00')
check('B: no transport above cap', line(eB, 'AUXILIO_TRANSPORTE') === '')
check('B: deductions (salud/pensión 106.250 + libranza)', line(eB, 'SALUD_EMPLEADO') === '106250.00' && line(eB, 'LIBRANZA') === '100000.00')
check('B: net = 2.543.750', rc(eB, 'net_pay') === '2543750.00', rc(eB, 'net_pay'))
const per = sql(`select status||'|'||employee_count||'|'||total_earned||'|'||total_deductions||'|'||total_net from payroll_periods where id='${nov.id}'`)
check('period totals = sum of receipts', per === 'liquidada|2|4456250.00|432500.00|4023750.00', per)
check('voided input is not liquidated', line(eB, 'OTRA_DEDUCCION') === '')

// ── Garantías en BD (saltándose la API) ──────────────────────────
check('DB: receipt totals cannot be written directly', /computed from their lines|can no longer change/.test(sqlErr(`${ctx} update payroll_receipts set total_earned=1, net_pay=1 where period_id='${nov.id}'`)))
check('DB: lines are immutable', /immutable/.test(sqlErr(`${ctx} update payroll_lines set amount=1 where period_id='${nov.id}'`)))
check('DB: line delete blocked once liquidated', /can no longer change/.test(sqlErr(`${ctx} delete from payroll_lines where period_id='${nov.id}'`)))
check('DB: negative line amount rejected', /chk_payroll_lines_amount|can no longer change/.test(sqlErr(`${ctx} insert into payroll_lines (tenant_id,receipt_id,period_id,concept_code,description,line_type,amount) select tenant_id,id,period_id,'X','x','devengo',-5 from payroll_receipts where period_id='${nov.id}' limit 1`)))
check('DB: inputs frozen after liquidation (API → 409)', (await inp(eB, { conceptType: 'bonificacion_salarial', amount: 1 })).status === 409)
check('DB: period fields frozen', /can no longer change/.test(sqlErr(`${ctx} update payroll_periods set period_end='2026-11-29' where id='${nov.id}'`)))
check('DB: parameters locked after liquidation', /locked/.test(sqlErr(`${ctx} update payroll_parameters set minimum_wage=1 where tenant_id='${T.id}' and year=2026`)))
check('parameters API locked → 409', (await call('PUT', '/payroll/parameters/2026', HR, PARAMS)).status === 409)
check('DB: approver cannot equal liquidator', /sod_approve/.test(sqlErr(`${ctx} update payroll_periods set status='aprobada', approved_by=liquidated_by, approved_at=now() where id='${nov.id}'`)))
check('DB: invalid transition', /Invalid payroll period transition/.test(sqlErr(`${ctx} update payroll_periods set status='pagada' where id='${nov.id}'`)))

// ── Separación de funciones ──────────────────────────────────────
check('approve needs payroll:approve (hr → 403)', (await call('POST', `/payroll/periods/${nov.id}/approve`, HR)).status === 403)
check('cannot pay a non-approved period', (await call('POST', `/payroll/periods/${nov.id}/pay`, TR)).status === 409)
const sep = (await call('POST', '/payroll/periods', A, { periodType: 'mensual', periodStart: '2026-09-01', periodEnd: '2026-09-30' })).data
check('admin liquidates September', ok(await call('POST', `/payroll/periods/${sep.id}/liquidate`, A)))
const selfAppr = await call('POST', `/payroll/periods/${sep.id}/approve`, A)
check('liquidator cannot approve (even tenant_admin) → 403', selfAppr.status === 403 && /Separation of duties/.test(selfAppr.message ?? ''), fmt(selfAppr))
check('another user approves September', ok(await call('POST', `/payroll/periods/${sep.id}/approve`, AP)))
const selfPay = await call('POST', `/payroll/periods/${sep.id}/pay`, AP)
check('approver cannot pay → 403', selfPay.status === 403, fmt(selfPay))
const adminApproveOct = null
check('treasury pays September', ok(await call('POST', `/payroll/periods/${sep.id}/pay`, TR)))
check('September closes (by approver)', ok(await call('POST', `/payroll/periods/${sep.id}/close`, AP)))
check('DB: closed period is final', /closed and can no longer change/.test(sqlErr(`${ctx} update payroll_periods set status='pagada' where id='${sep.id}'`)))

// ── Aprobar y modificar a la vez ─────────────────────────────────
const oct = (await call('POST', '/payroll/periods', HR, { periodType: 'mensual', periodStart: '2026-10-01', periodEnd: '2026-10-31' })).data
await call('POST', `/payroll/periods/${oct.id}/liquidate`, HR)
const r2 = await Promise.all([call('POST', `/payroll/periods/${oct.id}/approve`, AP), call('POST', `/payroll/periods/${oct.id}/reopen`, HR, { reason: 'Corrección de conceptos' })])
const st = sql(`select status from payroll_periods where id='${oct.id}'`), rcn = Number(sql(`select count(*) from payroll_receipts where period_id='${oct.id}'`))
check('approve vs reopen race: one wins, no mixed state', r2.filter(ok).length === 1 && r2.filter(r => r.status === 409).length === 1 && ((st === 'aprobada' && rcn === 2) || (st === 'borrador' && rcn === 0)), `${r2.map(fmt).join(' | ')} ${st} ${rcn}`)
check('after approval a draft-only action fails', st !== 'aprobada' || (await call('POST', `/payroll/periods/${oct.id}/reopen`, HR, { reason: 'Intento tardío' })).status === 409)

// ── Aprobación de noviembre y colillas "solo propio" ─────────────
check('own receipts hidden before approval', ((await call('GET', '/payroll/me/receipts', U1)).data ?? []).length === 0 || ((await call('GET', '/payroll/me/receipts', U1)).data ?? []).every(r => r.periodNumber !== nov.number))
check('approve November', ok(await call('POST', `/payroll/periods/${nov.id}/approve`, AP)))
check('DB: receipts frozen after approval', /can no longer change/.test(sqlErr(`${ctx} delete from payroll_receipts where period_id='${nov.id}'`)))
check('reopen after approval → 409', (await call('POST', `/payroll/periods/${nov.id}/reopen`, HR, { reason: 'No debe poder' })).status === 409)
const mineA = (await call('GET', '/payroll/me/receipts', U1)).data ?? []
const novA = mineA.find(r => r.periodNumber === nov.number)
check('employee A sees only own receipts', !!novA && mineA.every(r => r.employeeId === eA.id), JSON.stringify(mineA.map(r => r.employeeId)))
const idB = sql(`select id from payroll_receipts where period_id='${nov.id}' and employee_id='${eB.id}'`)
check("employee A cannot read B's receipt → 404", (await call('GET', `/payroll/me/receipts/${idB}`, U1)).status === 404)
const one = await call('GET', `/payroll/me/receipts/${novA?.id}`, U1)
check('own receipt with its earnings and deductions lines and the net pay', ok(one) && one.data.lines.length >= 3 && one.data.lines.every(l => ['devengo', 'deduccion'].includes(l.lineType)) && one.data.netPay === 1480000, fmt(one))
check("employee's own receipt hides employer contributions and provisions (lines and totals) from the response", ok(one) && !(one.data?.lines ?? []).some(l => ['aporte_empleador', 'provision'].includes(l.lineType)) && one.data?.totalEmployerContributions === undefined && one.data?.totalProvisions === undefined && (one.data?.lines ?? []).length > 0, JSON.stringify(one.data?.lines?.map(l => l.lineType)))
check("own receipt list also hides employer totals", mineA.length > 0 && mineA.every(r => r.totalEmployerContributions === undefined && r.totalProvisions === undefined))
check('nurse cannot use HR receipt endpoint → 403', (await call('GET', `/payroll/receipts/${novA?.id}`, U1)).status === 403)
check('HR reads any receipt', ok(await call('GET', `/payroll/receipts/${idB}`, HR)))
check('user without employee file → 404', (await call('GET', '/payroll/me/receipts', tokens['cashier@t.test'])).status === 404)

// ── CSV, vacaciones, reportes ────────────────────────────────────
const csv = await fetch(`${process.env.IT_API_PORT ? `http://127.0.0.1:${process.env.IT_API_PORT}` : 'http://127.0.0.1:4999'}/api/v1/payroll/periods/${nov.id}/export`, { headers: { authorization: `Bearer ${HR}` } })
const txt = await csv.text()
check('CSV export has header and 2 rows', csv.status === 200 && txt.trim().split('\n').length === 3 && txt.startsWith('period,employee_code'), txt.slice(0, 120))
check('CSV export audited', Number(sql(`select count(*) from audit_logs where action='EXPORT' and resource_type='payroll_period'`)) === 1)
check('CSV export needs payroll:read → 403 for nurse', (await call('GET', `/payroll/periods/${nov.id}/export`, U1)).status === 403)
const vac = await call('GET', `/payroll/vacations/${eA.id}?asOf=2026-12-31`, HR)
check('vacation balance: 15 accrued − 5 taken = 10', ok(vac) && vac.data.accruedDays === 15 && vac.data.takenDays === 5 && vac.data.balanceDays === 10, fmt(vac))
check('own vacation balance', (await call('GET', '/payroll/me/vacations?asOf=2026-12-31', U1)).data?.balanceDays === 10)
const hc = await call('GET', '/payroll/reports/headcount?asOf=2026-11-30', HR)
check('headcount: 3 employees, contract types', ok(hc) && hc.data.total === 3 && hc.data.byContractType.some(c => c.key === 'prestacion_servicios'), fmt(hc))
const lc = await call('GET', `/payroll/reports/labor-cost/${nov.id}`, HR)
check('labor cost = earned + employer + provisions', ok(lc) && lc.data.totals.totalEarned === 4456250 && lc.data.totals.laborCost === Math.round((4456250 + lc.data.totals.employerContributions + lc.data.totals.provisions) * 100) / 100, fmt(lc))
check('labor cost of a draft → 409', (await call('GET', `/payroll/reports/labor-cost/${p27.data.id}`, HR)).status === 409)

// ── Pago de noviembre y cierre ───────────────────────────────────
check('pay November', ok(await call('POST', `/payroll/periods/${nov.id}/pay`, TR)))
check('close November', ok(await call('POST', `/payroll/periods/${nov.id}/close`, AP)))

// ── Aislamiento y auditoría ──────────────────────────────────────
check('other hospital cannot see the period → 404', (await call('GET', `/payroll/periods/${nov.id}`, B2)).status === 404)
check('other hospital sees no periods or contracts', ((await call('GET', '/payroll/periods', B2)).data ?? []).length === 0 && ((await call('GET', '/payroll/contracts', B2)).data ?? []).length === 0)
check('other hospital cannot create a contract for our employee → 404', (await call('POST', '/payroll/contracts', B2, { employeeId: eB.id, contractType: 'termino_indefinido', salaryType: 'ordinario', startDate: '2026-01-01', arlRiskClass: 1, baseSalary: 1 })).status === 404)
check('other hospital cannot read our receipt → 404', (await call('GET', `/payroll/receipts/${idB}`, B2)).status === 404)
check('mutations audited (periods, states, contracts, parameters)', ['payroll_period', 'employee_contract', 'payroll_parameters', 'payroll_input', 'employee_contract_salary'].every(t => Number(sql(`select count(*) from audit_logs where resource_type='${t}' and action<>'READ'`)) > 0))
check('state changes audited', Number(sql(`select count(*) from audit_logs where resource_type='payroll_period' and action='STATE_CHANGE'`)) >= 8)
check('receipt reads audited (HR and self)', Number(sql(`select count(*) from audit_logs where resource_type='payroll_receipt' and action='READ'`)) >= 4)
check('payroll tables have RLS', sql(`select count(*) from pg_tables where tablename like 'payroll_%' and rowsecurity`) === '5')
report()
