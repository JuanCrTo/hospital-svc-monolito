// Reportes gerenciales: cada cifra se valida contra datos sembrados (rango fijo de octubre de 2026) y contra cálculos
// independientes por SQL; permisos con/sin dinero, alcance por sede, rango máximo, CSV auditado, aislamiento y aplicación defensiva.
import { randomUUID as U } from 'node:crypto'
import { BASE, call as rawCall, check, ctx, fmt, login, newPatient, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

// Reintento ante un socket keep-alive cerrado por el servidor (solo ocurre antes de enviar la petición).
const call = async (...a) => { try { return await rawCall(...a) } catch { return rawCall(...a) } }

const { T, F1, tokens } = await setupTenant('rp', 'admin@t.test', [['cartera@t.test', ['executive_manager']], ['auditor@t.test', ['hr_manager']], ['doc@t.test', ['physician']], ['dir@t.test', ['pharmacist']]])
let EXEC = tokens['cartera@t.test'], HR = tokens['auditor@t.test']
const A = tokens.admin, PHYS = tokens['doc@t.test'], PH = tokens['dir@t.test']
const ADMIN = uid('admin@t.test')
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const q = '?from=2026-10-01&to=2026-10-31'
const get = (path, token, qs = q) => call('GET', `/reports/${path}${qs}`, token)

// ── Siembra: fixtures de lectura (sin triggers; los CHECK y las FK siguen vigentes) ──
const P1 = await newPatient(A)
const ids = n => Array.from({ length: n }, U)
const ctxSql = `select set_config('app.tenant_id','${T.id}',false); set session_replication_role = replica;`
const seed = (...stmts) => sqlErr(`${ctxSql} ${stmts.join(';\n')}`)
const ok = (name, r) => check(name, r === 'OK', r)
const apt = (f, st, start, room) =>
  `insert into appointments (tenant_id, facility_id, patient_id, provider_user_id, starts_at, ends_at, status, created_by, room_id${st === 'cancelled' ? ', canceled_at, cancellation_reason' : ''}) values ('${T.id}','${f}','${P1}','${ADMIN}','${start}','${start}'::timestamptz + interval '30 minutes','${st}','${ADMIN}',${room ? `'${room}'` : 'null'}${st === 'cancelled' ? ", now(), 'Prueba'" : ''})`
const [R1, E1, E2, E3, C1, C2, C3, T1, T2, B1, B2, B3, ENC, ADM, LT, ORD, PY, PER, IV1, IV2, IV3, IV4, IV5, IV8, IV9, IV6, IV7, FIL, FINV, M1, L1, L2, L3, L4, REC1, REC2, REC3, PER2] = ids(38)
const aps = [
  ...[1, 2, 3, 4].map(d => [F1, 'completed', `2026-10-0${d}T15:00:00Z`, d <= 2 ? R1 : '']),
  [F1, 'completed', '2026-11-01T04:30:00Z', ''], [F1, 'completed', '2026-11-01T05:30:00Z', ''], [F1, 'completed', '2026-10-01T04:30:00Z', ''],
  [F1, 'no_show', '2026-10-06T15:00:00Z', ''], [F1, 'no_show', '2026-10-07T15:00:00Z', ''],
  [F1, 'cancelled', '2026-10-08T15:00:00Z', R1], [F1, 'cancelled', '2026-10-09T15:00:00Z', ''],
  [F1, 'scheduled', '2026-10-13T15:00:00Z', ''], [F1, 'scheduled', '2026-10-14T15:00:00Z', ''],
  [F1, 'completed', '2026-09-10T15:00:00Z', ''], [F1, 'completed', '2026-09-11T15:00:00Z', ''],
  [F2, 'completed', '2026-10-05T15:00:00Z', ''], [F2, 'completed', '2026-10-06T15:00:00Z', ''], [F2, 'completed', '2026-10-07T15:00:00Z', '']
].map(([f, st, s, r]) => apt(f, st, s, r))
ok('seed: rooms, schedule and appointments', seed(
  `insert into rooms (id, tenant_id, facility_id, code, name, room_type) values ('${R1}','${T.id}','${F1}','R-1','R1','general_consultation')`,
  `insert into provider_schedules (tenant_id, facility_id, provider_user_id, weekday, start_time, end_time, slot_minutes, status, room_id) values ('${T.id}','${F1}','${ADMIN}',1,'08:00','12:00',30,'active','${R1}')`,
  ...aps))

// Camas
ok('seed: beds', seed(
  `insert into beds (id, tenant_id, facility_id, code, ward) values ('${B1}','${T.id}','${F1}','B1','W'),('${B2}','${T.id}','${F1}','B2','W'),('${B3}','${T.id}','${F2}','B3','W')`,
  `insert into encounters (id, tenant_id, facility_id, patient_id, provider_user_id, opened_at, opened_by) values ('${ENC}','${T.id}','${F1}','${P1}','${ADMIN}','2026-10-01T10:00:00Z','${ADMIN}')`,
  `insert into admissions (id, tenant_id, facility_id, patient_id, encounter_id, admitted_by, admitted_at) values ('${ADM}','${T.id}','${F1}','${P1}','${ENC}','${ADMIN}','2026-10-01T10:00:00Z')`,
  `insert into bed_assignments (tenant_id, facility_id, admission_id, bed_id, assigned_by, assigned_at, released_at) values
     ('${T.id}','${F1}','${ADM}','${B1}','${ADMIN}','2026-10-10T12:00:00Z','2026-10-15T12:00:00Z'),
     ('${T.id}','${F1}','${ADM}','${B2}','${ADMIN}','2026-09-30T00:00:00Z','2026-10-03T05:00:00Z'),
     ('${T.id}','${F1}','${ADM}','${B1}','${ADMIN}','2026-10-30T05:00:00Z',null)`))

// Laboratorio: TAT 2, 3, 5 y 10 h (meta 4 h) + 1 rechazada + 1 en septiembre
const spec = (n, collected, hours, status = 'procesada') =>
  `insert into lab_specimens (tenant_id, facility_id, order_id, test_id, accession_number, specimen_type, created_by, status, collected_at, collected_by, received_at, received_by, processed_at${status === 'rechazada' ? ", rejection_reason, rejected_at, rejected_by" : ''}) values ('${T.id}','${F1}','${ORD}','${LT}','ACC-${n}','suero','${ADMIN}','${status}','${collected}','${ADMIN}','${collected}','${ADMIN}',${status === 'procesada' ? `'${collected}'::timestamptz + interval '${hours} hours'` : 'null'}${status === 'rechazada' ? ", 'hemolizada', '2026-10-12T12:00:00Z', '" + ADMIN + "'" : ''})`
ok('seed: lab', seed(
  `insert into lab_tests (id, tenant_id, code, name, section, specimen_type, tat_hours) values ('${LT}','${T.id}','HEM','Hemograma','hematologia','sangre_total',4)`,
  `insert into clinical_orders (id, tenant_id, facility_id, encounter_id, patient_id, ordered_by, order_type, code, name, requested_at) values ('${ORD}','${T.id}','${F1}','${ENC}','${P1}','${ADMIN}','lab','HEM','Hemograma','2026-10-01T10:00:00Z')`,
  spec(1, '2026-10-10T12:00:00Z', 2), spec(2, '2026-10-11T12:00:00Z', 3), spec(3, '2026-10-12T12:00:00Z', 5), spec(4, '2026-10-13T12:00:00Z', 10),
  spec(5, '2026-10-12T10:00:00Z', 0, 'rechazada'), spec(6, '2026-09-10T12:00:00Z', 1)))

// Inventario
const mv = (item, qty, bal, cost, at) => `insert into stock_movements (tenant_id, facility_id, inventory_item_id, movement_type, quantity, balance_after, performed_by, created_at, unit_cost) values ('${T.id}','${F1}','${item}','dispense',${qty},${bal},'${ADMIN}','${at}',${cost})`
const inDays = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
ok('seed: inventory', seed(
  `insert into medications (id, tenant_id, code, name, active_ingredient, concentration, unit_of_measure) values ('${M1}','${T.id}','M-1','Med uno','x','1','tableta')`,
  `insert into inventory_items (id, tenant_id, facility_id, medication_id, lot_number, expires_on, quantity_on_hand, unit_cost) values
     ('${L1}','${T.id}','${F1}','${M1}','L1','${inDays(300)}',100,50),('${L2}','${T.id}','${F1}','${M1}','L2','${inDays(30)}',20,10),
     ('${L3}','${T.id}','${F1}','${M1}','L3','${inDays(-1)}',5,null),('${L4}','${T.id}','${F1}','${M1}','L4','${inDays(10)}',0,10)`,
  mv(L1, -30, 70, 50, '2026-10-10T15:00:00Z'), mv(L2, -10, 10, 10, '2026-10-20T15:00:00Z'), mv(L1, -5, 65, 50, '2026-09-10T15:00:00Z')))

// Facturación
const inv = (id, num, st, sub, disc, tax, total, paid, bal, issued, due, fac = F1, payer = null, patient = P1) =>
  `insert into invoices (id, tenant_id, facility_id, patient_id, number, status, subtotal, discount_total, tax_total, total, amount_paid, balance, issued_at, due_date, created_by, payer_id) values ('${id}','${T.id}','${fac}','${patient}',${num ? `'${num}'` : 'null'},'${st}',${sub},${disc},${tax},${total},${paid},${bal},${issued ? `'${issued}'` : 'null'},${due ? `'${due}'` : 'null'},'${ADMIN}',${payer ? `'${payer}'` : 'null'})`
const line = (i, pos, code, desc, qty, total) => `insert into invoice_lines (tenant_id, invoice_id, position, service_code, description, quantity, unit_price, total) values ('${T.id}','${i}',${pos},'${code}','${desc}',${qty},${total / qty},${total})`
const pay = (i, amount, method, status, at, n) => `insert into payments (tenant_id, invoice_id, patient_id, amount, method, status, channel, paid_at, receipt_number) values ('${T.id}','${i}','${P1}',${amount},'${method}','${status}','front_desk',${at ? `'${at}'` : 'null'},${n ? `'${n}'` : 'null'})`
ok('seed: financial', seed(
  `insert into payers (id, tenant_id, code, nit, name, type) values ('${PY}','${T.id}','PY-1','900123456','=SUMA(1)','eps_contributivo')`,
  inv(IV1, 'RP-1', 'paid', 1000000, 0, 0, 1000000, 1000000, 0, '2026-10-10T15:00:00Z', null),
  inv(IV2, 'RP-2', 'partially_paid', 500000, 0, 0, 500000, 200000, 300000, '2026-10-10T16:00:00Z', '2026-09-20', F1, PY),
  inv(IV3, 'RP-3', 'issued', 850000, 50000, 0, 800000, 0, 800000, '2026-10-11T15:00:00Z', '2026-10-20', F1, PY),
  inv(IV4, 'RP-4', 'issued', 168000, 0, 32000, 200000, 0, 200000, '2026-10-12T15:00:00Z', '2026-12-01'),
  inv(IV5, 'RP-5', 'issued', 100000, 0, 0, 100000, 0, 100000, '2026-09-10T15:00:00Z', '2026-09-15'),
  inv(IV8, 'RP-8', 'issued', 400000, 0, 0, 400000, 0, 400000, '2026-06-10T15:00:00Z', '2026-06-30'),
  inv(IV9, 'RP-9', 'issued', 7777777, 0, 0, 7777777, 0, 7777777, '2026-10-12T15:00:00Z', '2026-10-30', F2),
  inv(IV6, null, 'draft', 999, 0, 0, 999, 0, 999, null, null),
  line(IV1, 1, 'CONS', 'Consulta', 2, 400000), line(IV1, 2, 'LAB', 'Laboratorio', 1, 600000), line(IV2, 1, 'CONS', 'Consulta', 1, 500000),
  line(IV3, 1, 'IMG', 'Imagen', 1, 800000), line(IV4, 1, 'LAB', 'Laboratorio', 1, 200000),
  pay(IV1, 1000000, 'cash', 'approved', '2026-10-11T15:00:00Z', 'RC-1'), pay(IV2, 200000, 'card', 'approved', '2026-10-12T15:00:00Z', 'RC-2'),
  pay(IV3, 50000, 'cash', 'pending', null, null), pay(IV5, 100000, 'cash', 'approved', '2026-09-12T15:00:00Z', 'RC-3'), pay(IV9, 300000, 'cash', 'approved', '2026-10-13T15:00:00Z', 'RC-4'),
  `insert into claim_filings (id, tenant_id, payer_id, number, created_by) values ('${FIL}','${T.id}','${PY}','RAD-1','${ADMIN}')`,
  `insert into claim_filing_invoices (id, tenant_id, filing_id, invoice_id, amount) values ('${FINV}','${T.id}','${FIL}','${IV2}',500000)`,
  `insert into claim_glosas (tenant_id, filing_id, filing_invoice_id, invoice_id, concept_code, specific_code, amount, payer_observation, notified_at, response_deadline, created_by, status) values ('${T.id}','${FIL}','${FINV}','${IV2}',1,'101',30000,'x','2026-10-05','2026-10-20','${ADMIN}','abierta')`,
  `insert into claim_glosas (tenant_id, filing_id, filing_invoice_id, invoice_id, concept_code, specific_code, amount, payer_observation, notified_at, response_deadline, created_by, status, response_code, accepted_amount, rejected_amount, responded_at) values ('${T.id}','${FIL}','${FINV}','${IV2}',1,'102',10000,'x','2026-10-06','2026-10-20','${ADMIN}','respondida','997',0,10000,now())`))

// Talento humano
const ct = (id, e) => `insert into employee_contracts (id, tenant_id, employee_id, contract_type, salary_type, start_date, position_title, arl_risk_class, created_by) values ('${id}','${T.id}','${e}','termino_indefinido','ordinario','2020-01-01','Enfermero',1,'${ADMIN}')`
const sa = (e, t, day, status, fac = F1) => `insert into shift_assignments (tenant_id, facility_id, employee_id, template_id, shift_date, starts_at, ends_at, status, created_by) values ('${T.id}','${fac}','${e}','${t}','${day}','${day}T12:00:00Z',('${day}T12:00:00Z'::timestamptz + interval '12 hours'),'${status}','${ADMIN}')`
const rc = (id, p, e, c, sal, earned, ded, contrib, prov) => `insert into payroll_receipts (id, tenant_id, period_id, employee_id, contract_id, employee_code, employee_name, document_type, document_number, position_title, contract_type, salary_type, monthly_salary, days_paid, total_earned, total_deductions, net_pay, total_employer_contributions, total_provisions) values ('${id}','${T.id}','${p}','${e}','${c}','X','X','CC','1','Enfermero','termino_indefinido','ordinario',${sal},30,${earned},${ded},${earned - ded},${contrib},${prov})`
const pi = (e, concept, hours, voided = false) => `insert into payroll_inputs (tenant_id, period_id, employee_id, concept_type, hours, created_by${voided ? ', voided_at, voided_by, void_reason' : ''}) values ('${T.id}','${PER}','${e}','${concept}',${hours},'${ADMIN}'${voided ? `, now(), '${ADMIN}', 'x'` : ''})`
ok('seed: hr', seed(
  emp(E1, 'E1', F1), emp(E2, 'E2', F1), emp(E3, 'E3', F2),
  ct(C1, E1), ct(C2, E2), ct(C3, E3),
  `insert into shift_templates (id, tenant_id, facility_id, code, name, shift_type, start_time, end_time, crosses_midnight, min_staff) values ('${T1}','${T.id}','${F1}','D','Dia','diurno','07:00','19:00',false,2),('${T2}','${T.id}','${F1}','N','Noche','nocturno','19:00','07:00',true,1)`,
  sa(E1, T1, '2026-10-01', 'completed'), sa(E2, T1, '2026-10-01', 'completed'), sa(E1, T1, '2026-10-02', 'completed'),
  sa(E1, T1, '2026-10-03', 'planned'), sa(E2, T1, '2026-10-03', 'absent'), sa(E2, T2, '2026-10-10', 'confirmed'), sa(E3, T1, '2026-10-01', 'planned', F2), sa(E1, T1, '2026-09-10', 'completed'),
  `insert into payroll_periods (id, tenant_id, number, period_type, period_start, period_end, status, employee_count, total_earned, total_deductions, total_net, total_employer_contributions, total_provisions, parameters_snapshot, liquidated_by, liquidated_at, approved_by, approved_at, created_by) values ('${PER}','${T.id}','NOM-1','mensual','2026-10-01','2026-10-30','aprobada',3,7000000,600000,6400000,1600000,1200000,'{}','${ADMIN}',now(),'${uid('cartera@t.test')}',now(),'${ADMIN}')`,
  rc(REC1, PER, E1, C1, 3000000, 3500000, 300000, 800000, 600000), rc(REC2, PER, E2, C2, 2000000, 2200000, 200000, 500000, 400000), rc(REC3, PER, E3, C3, 1000000, 1300000, 100000, 300000, 200000),
  pi(E1, 'hora_extra_diurna', 10), pi(E2, 'hora_extra_nocturna', 4), pi(E2, 'recargo_nocturno', 8), pi(E1, 'hora_extra_diurna', 99, true), pi(E3, 'hora_extra_diurna', 50)))
function emp(id, code, fac) {
  return `insert into employees (id, tenant_id, employee_code, document_type, document_number, first_name, last_name, position_title, contract_type, hire_date, work_schedule, primary_facility_id) values ('${id}','${T.id}','${code}','CC','${code}','N${code}','A${code}','Enfermero','termino_indefinido','2020-01-01','tiempo_completo','${fac}')`
}

// ── Permisos ──────────────────────────────────────────────────────
check('no token → 401', (await get('dashboard', null)).status === 401)
check('physician (no report:read) → 403 on every report', (await Promise.all(['dashboard', 'care', 'financial', 'logistics', 'hr', 'compare'].map(p => get(p, PHYS)))).every(r => r.status === 403))
check('hr_manager (read only) → financial report 403', (await get('financial', HR)).status === 403)
check('hr_manager cannot export the financial report → 403', (await get('export', HR, `${q}&report=financial`)).status === 403)
for (const p of ['dashboard', 'care', 'logistics', 'hr', 'compare']) check(`hr_manager can read ${p}`, (await get(p, HR)).status === 200)
check('invalid facility format → 400', (await get('care', EXEC, `${q}&facilityId=zzz`)).status === 400)

// ── Asistencial ───────────────────────────────────────────────────
const care = await get('care', EXEC)
check('care: 200 with the active facility by default', care.status === 200 && care.data.facilityIds.length === 1 && care.data.facilityIds[0] === F1, fmt(care))
const ap = care.data.appointments
check('appointments by status (boundary-aware, Bogotá time): 5 completed, 2 no_show, 2 cancelled, 2 scheduled = 11', ap.total === 11 && ap.byStatus.completed === 5 && ap.byStatus.no_show === 2 && ap.byStatus.cancelled === 2 && ap.byStatus.scheduled === 2, JSON.stringify(ap))
check('no-show rate = 2 / (11 - 2 cancelled) = 22.22 %; cancellation 18.18 %', ap.noShowRatePct === 22.22 && ap.cancellationRatePct === 18.18, JSON.stringify(ap))
check('independent SQL: appointments of F1 in October (Bogotá)', sql(`${ctxSql} select count(*) from appointments where facility_id='${F1}' and (starts_at at time zone 'America/Bogota')::date between '2026-10-01' and '2026-10-31'`).split('\n').pop() === '11')
check('rooms: 60 booked min (cancelled excluded) / 4 Mondays × 240 min = 6.25 %', care.data.rooms.bookedMinutes === 60 && care.data.rooms.availableMinutes === 960 && care.data.rooms.occupancyPct === 6.25, JSON.stringify(care.data.rooms))
check('beds: 5 + 2 + 2 occupied bed-days over 2 beds × 31 days = 14.52 %', care.data.beds.occupiedBedDays === 9 && care.data.beds.totalBeds === 2 && care.data.beds.availableBedDays === 62 && care.data.beds.occupancyPct === 14.52, JSON.stringify(care.data.beds))
const lab = care.data.lab
check('lab TAT: avg 5 h, p90 8.5 h, 50 % within the 4 h target, 1 rejected', lab.processedSpecimens === 4 && lab.avgTatHours === 5 && lab.p90TatHours === 8.5 && lab.withinTargetPct === 50 && lab.rejectedSpecimens === 1, JSON.stringify(lab))
check('independent SQL: lab average TAT', sql(`${ctxSql} select round(avg(extract(epoch from processed_at-collected_at)/3600)::numeric,2) from lab_specimens where status='procesada' and facility_id='${F1}' and processed_at >= '2026-10-01T05:00Z' and processed_at < '2026-11-01T05:00Z'`).split('\n').pop() === '5.00')

// ── Financiero ────────────────────────────────────────────────────
const fin = await get('financial', EXEC)
check('financial: 200 for executive_manager', fin.status === 200 && fin.data.includesMoney === true, fmt(fin))
check('billing: 4 invoices (draft, September, June and F2 excluded), subtotal 2,518,000, discounts 50,000, taxes 32,000, total 2,500,000', JSON.stringify(fin.data.billing) === JSON.stringify({ invoiceCount: 4, subtotal: 2518000, discounts: 50000, taxes: 32000, total: 2500000, creditedTotal: 0 }), JSON.stringify(fin.data.billing))
check('independent SQL: billed total', sql(`${ctxSql} select sum(total) from invoices where facility_id='${F1}' and status in ('issued','partially_paid','paid','credited') and issued_at >= '2026-10-01T05:00Z' and issued_at < '2026-11-01T05:00Z'`).split('\n').pop() === '2500000.00')
check('collections: only approved payments of F1 in range = 1,200,000 (cash 1,000,000 + card 200,000)', fin.data.collections.total === 1200000 && fin.data.collections.paymentCount === 2 && fin.data.collections.byMethod.length === 2, JSON.stringify(fin.data.collections))
const ag = fin.data.receivablesAging
check('aging at 2026-10-31: current 200,000; 1-30 800,000; 31-60 400,000 (300,000 + 100,000); 61-90 0; 90+ 400,000; total 1,800,000 in 5 invoices', ag.current === 200000 && ag.d1_30 === 800000 && ag.d31_60 === 400000 && ag.d61_90 === 0 && ag.d90_plus === 400000 && ag.total === 1800000 && ag.openInvoices === 5, JSON.stringify(ag))
check('independent SQL: open balance of F1', sql(`${ctxSql} select sum(balance) from invoices where facility_id='${F1}' and status in ('issued','partially_paid') and balance>0`).split('\n').pop() === '1800000.00')
check('glosas: 2 for 40,000 (open 30,000; answered 10,000 with 10,000 rejected)', fin.data.glosas.count === 2 && fin.data.glosas.amount === 40000 && fin.data.glosas.byStatus.find(s => s.status === 'respondida').rejectedAmount === 10000, JSON.stringify(fin.data.glosas))
check('revenue by payer: EPS 1,300,000 first, then Particular 1,200,000 (balance 200,000)', fin.data.revenueByPayer[0].total === 1300000 && fin.data.revenueByPayer[1].payer === 'Particular' && fin.data.revenueByPayer[1].total === 1200000 && fin.data.revenueByPayer[1].balance === 200000, JSON.stringify(fin.data.revenueByPayer))
check('revenue by service: CONS 3 u / 900,000; IMG 800,000; LAB 2 u / 800,000', JSON.stringify(fin.data.revenueByService.map(s => [s.serviceCode, s.quantity, s.total])) === JSON.stringify([['CONS', 3, 900000], ['IMG', 1, 800000], ['LAB', 2, 800000]]), JSON.stringify(fin.data.revenueByService))

// ── Logístico ─────────────────────────────────────────────────────
const lg = await get('logistics', EXEC)
const iv = lg.data?.inventory
check('inventory: 125 units, 3 lots with stock (zero lot excluded), 1 without cost, valuation 5,200', lg.status === 200 && iv.unitsOnHand === 125 && iv.lotsWithStock === 3 && iv.lotsWithoutCost === 1 && iv.valuation === 5200, JSON.stringify(iv))
check('rotation 40 / 125 = 0.32; coverage = 125 / (40 / 31 days) = 96.88 days', iv.rotation === 0.32 && iv.coverageDays === 96.88, JSON.stringify(iv))
check('expiring (90 days): the lot due in 30 days + the already expired one', lg.data.expiring.lots === 2 && lg.data.expiring.alreadyExpired === 1, JSON.stringify(lg.data.expiring))
check('consumption: Med uno 40 units (the September movement is outside)', lg.data.consumption.top[0].units === 40 && lg.data.consumption.top[0].value === 1600, JSON.stringify(lg.data.consumption))
const lg5 = await get('logistics', EXEC, `${q}&expiringDays=5`)
check('expiringDays=5 leaves only the already expired lot', lg5.data.expiring.lots === 1 && lg5.data.expiring.windowDays === 5, JSON.stringify(lg5.data?.expiring))
check('expiringDays out of range → 400', (await get('logistics', EXEC, `${q}&expiringDays=0`)).status === 400 && (await get('logistics', EXEC, `${q}&expiringDays=9999`)).status === 400)
const lgPh = await get('logistics', PH)
check('pharmacist (no report:financial): quantities yes, no valuation or values', lgPh.status === 200 && lgPh.data.inventory.unitsOnHand === 125 && !('valuation' in lgPh.data.inventory) && !('value' in lgPh.data.consumption.top[0]) && lgPh.data.includesMoney === false, JSON.stringify(lgPh.data?.inventory))
check('optional modules present (equipment, maintenance, purchasing)', lg.data.equipment && lg.data.maintenance && lg.data.purchasing, Object.keys(lg.data).join())
sql('alter table medical_equipment rename to medical_equipment_x')
const lgNoEq = await get('logistics', EXEC)
sql('alter table medical_equipment_x rename to medical_equipment')
check('defensive: without the equipment table the report still works (no equipment key)', lgNoEq.status === 200 && !('equipment' in lgNoEq.data) && 'maintenance' in lgNoEq.data, fmt(lgNoEq))

// ── Talento humano ────────────────────────────────────────────────
const hr = await get('hr', EXEC)
const h = hr.data
check('shift coverage: covered 5 of 93 required (5.38 %); fully covered 2 of 62 shift-days (3.23 %)', h.shiftCoverage.requiredStaff === 93 && h.shiftCoverage.coveredStaff === 5 && h.shiftCoverage.coveragePct === 5.38 && h.shiftCoverage.shiftDays === 62 && h.shiftCoverage.fullyCoveredShiftDaysPct === 3.23, JSON.stringify(h.shiftCoverage))
check('scheduled hours 72 (night template 12), 1 absence, 6 shifts (other facility and September excluded)', h.scheduledHours.totalHours === 72 && h.scheduledHours.nightTemplateHours === 12 && h.scheduledHours.absences === 1 && h.scheduledHours.shifts === 6, JSON.stringify(h.scheduledHours))
check('payroll hours: overtime 14, night 12 (voided and other-facility inputs excluded)', h.payrollHours.overtimeHours === 14 && h.payrollHours.nightHours === 12, JSON.stringify(h.payrollHours))
check('labor cost with report:financial: earned 5,700,000 + contributions 1,300,000 + provisions 1,000,000 = 8,000,000; salary base 5,000,000', h.laborCost.totalCost === 8000000 && h.laborCost.totalEarned === 5700000 && h.laborCost.monthlySalaryBase === 5000000 && h.laborCost.employees === 2, JSON.stringify(h.laborCost))
const hrHr = await get('hr', HR)
check('hr_manager without report:financial: NO salaries or cost, only headcount', JSON.stringify(hrHr.data.laborCost) === JSON.stringify({ employees: 2, receipts: 2 }) && hrHr.data.scheduledHours.totalHours === 72, JSON.stringify(hrHr.data?.laborCost))

// ── Tablero y comparativo ─────────────────────────────────────────
const t0 = Date.now()
const dash = await get('dashboard', EXEC)
const k = dash.data?.kpis
check('dashboard: consistent KPIs (money included)', dash.status === 200 && k.appointments === 11 && k.invoicedTotal === 2500000 && k.collectedTotal === 1200000 && k.receivablesTotal === 1800000 && k.glosasAmount === 40000 && k.inventoryValuation === 5200 && k.laborCost === 8000000 && k.shiftCoveragePct === 5.38 && k.roomOccupancyPct === 6.25 && k.bedOccupancyPct === 14.52 && k.labAvgTatHours === 5, JSON.stringify(k))
check('dashboard answers fast (aggregate queries)', Date.now() - t0 < 5000, `${Date.now() - t0} ms`)
check('dashboard shows expiring lots', dash.data.expiringLots90d === 2 && dash.data.alreadyExpiredLots === 1)
const dashHr = await get('dashboard', HR)
check('dashboard without report:financial: no money KPIs', dashHr.status === 200 && dashHr.data.kpis.appointments === 11 && !('invoicedTotal' in dashHr.data.kpis) && !('laborCost' in dashHr.data.kpis) && dashHr.data.includesMoney === false, JSON.stringify(dashHr.data?.kpis))
const cmp = await get('compare', EXEC, `${q}&compareFrom=2026-09-01&compareTo=2026-09-30`)
const row = n => cmp.data?.indicators.find(i => i.indicator === n)
check('compare: appointments 11 vs 3 (September: two + the 23:30 boundary one), delta 8, +266.67 %', cmp.status === 200 && row('appointments').current === 11 && row('appointments').previous === 3 && row('appointments').delta === 8 && row('appointments').deltaPct === 266.67, JSON.stringify(row('appointments')))
check('compare: no-show 22.22 → 0 (delta -22.22); lab TAT 5 h vs 1 h', row('noShowRatePct').previous === 0 && row('noShowRatePct').delta === 22.22 && row('labAvgTatHours').previous === 1, JSON.stringify([row('noShowRatePct'), row('labAvgTatHours')]))
check('compare: money — collected 1,200,000 vs 100,000; scheduled hours 72 vs 12', row('collectedTotal').previous === 100000 && row('scheduledHours').previous === 12, JSON.stringify([row('collectedTotal'), row('scheduledHours')]))
const cmpDef = await get('compare', EXEC)
check('compare without dates uses the previous period of the same length (2026-09-01 → 2026-09-30 is 30 d; this one is 31 d → 08-31 .. 09-30)', cmpDef.data?.previous.from === '2026-08-31' && cmpDef.data?.previous.to === '2026-09-30', JSON.stringify(cmpDef.data?.previous))
check('compare with only compareFrom → 400', (await get('compare', EXEC, `${q}&compareFrom=2026-09-01`)).status === 400)
check('compare without money for hr_manager', !('collectedTotal' in (await get('compare', HR)).data.indicators.reduce((a, i) => ({ ...a, [i.indicator]: 1 }), {})))

// ── Validaciones de rango (REPORTS_MAX_RANGE_DAYS=60) ─────────────
for (const [name, qs] of [['missing dates', ''], ['to before from', '?from=2026-10-31&to=2026-10-01'], ['impossible date', '?from=2026-02-30&to=2026-03-10'], ['bad format', '?from=01/10/2026&to=2026-10-31'], ['61-day range over the configured limit', '?from=2026-09-01&to=2026-10-31']]) {
  const r = await get('dashboard', EXEC, qs)
  check(`range: ${name} → 400`, r.status === 400, fmt(r))
}
const lim = await get('dashboard', EXEC, '?from=2026-09-02&to=2026-10-31')
check('range of exactly 60 days is accepted', lim.status === 200, fmt(lim))
check('the limit message is in Spanish and states the maximum', /máximo permitido es 60/.test((await get('dashboard', EXEC, '?from=2026-09-01&to=2026-10-31')).message ?? ''))
check('the comparison period is also limited', (await get('compare', EXEC, `${q}&compareFrom=2026-01-01&compareTo=2026-12-31`)).status === 400)

// ── Sedes ─────────────────────────────────────────────────────────
check('another facility not assigned to the user → 403', (await get('care', EXEC, `${q}&facilityId=${F2}`)).status === 403)
check('unknown / foreign facility id → 403', (await get('care', EXEC, `${q}&facilityId=${randomId()}`)).status === 403)
function randomId() { return U() }
const allNow = await get('care', EXEC, `${q}&facilityId=all`)
check('facilityId=all with a single assigned facility = that facility', allNow.status === 200 && allNow.data.appointments.total === 11 && allNow.data.facilityIds.length === 1, fmt(allNow))
const mid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'cartera@t.test').id
await call('POST', `/iam/memberships/${mid}/facilities`, A, { facilityId: F2 })
EXEC = await ctx('cartera@t.test', T.id, F1)
const both = await get('care', EXEC, `${q}&facilityId=all`)
check('after assigning F2: all → 11 + 3 = 14 appointments', both.status === 200 && both.data.appointments.total === 14 && both.data.facilityIds.length === 2, fmt(both))
const f2only = await get('financial', EXEC, `${q}&facilityId=${F2}`)
check('facility F2 alone: billing 7,777,777', f2only.status === 200 && f2only.data.billing.total === 7777777 && f2only.data.billing.invoiceCount === 1, fmt(f2only))
check('default (no facilityId) is still the active facility F1', (await get('care', EXEC)).data.appointments.total === 11)
const finAll = await get('financial', EXEC, `${q}&facilityId=all`)
check('financial all facilities: 2,500,000 + 7,777,777', finAll.data.billing.total === 10277777 && finAll.data.collections.total === 1500000, JSON.stringify(finAll.data?.billing))
// hr_manager solo tiene report:read: pedir "all" sin dinero sigue siendo válido pero sin cifras de dinero
const hrMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'auditor@t.test').id
await call('POST', `/iam/memberships/${hrMid}/facilities`, A, { facilityId: F2 })
HR = await ctx('auditor@t.test', T.id, F1)
check('hr_manager with two facilities: all without money', (await get('hr', HR, `${q}&facilityId=all`)).data.laborCost.totalCost === undefined)

// ── Aislamiento entre hospitales ──────────────────────────────────
const B = await setupTenant('rq', 'badmin@t.test', [['claims@t.test', ['executive_manager']]])
const XB = B.tokens['claims@t.test']
const dB = await get('dashboard', XB)
check('another hospital sees nothing of this one', dB.status === 200 && dB.data.kpis.appointments === 0 && dB.data.kpis.invoicedTotal === 0 && dB.data.kpis.inventoryValuation === 0, JSON.stringify(dB.data?.kpis))
check('another hospital cannot query this hospital\'s facility → 403', (await get('care', XB, `${q}&facilityId=${F1}`)).status === 403)
check('its financial report is empty', (await get('financial', XB)).data.billing.total === 0)

// ── CSV auditado ──────────────────────────────────────────────────
const exp = await fetch(`${BASE}/reports/export${q}&report=financial`, { headers: { authorization: `Bearer ${EXEC}` } })
const csv = await exp.text()
check('export: text/csv attachment with a header and the row count', exp.status === 200 && /text\/csv/.test(exp.headers.get('content-type')) && /attachment/.test(exp.headers.get('content-disposition')) && csv.startsWith('seccion,indicador,valor') && Number(exp.headers.get('x-export-rows')) === csv.trim().split('\r\n').length - 1, `${exp.status} ${csv.slice(0, 80)}`)
check('export: figures match the report (billing.total = 2500000)', /^billing,total,2500000$/m.test(csv.replace(/\r/g, '')), csv.slice(0, 300))
check('export: formula injection neutralised (payer =SUMA(1))', csv.includes("'=SUMA(1)") && !/,=SUMA/.test(csv), csv.slice(-300))
const expCare = await fetch(`${BASE}/reports/export${q}&report=care`, { headers: { authorization: `Bearer ${HR}` } })
check('export: hr_manager can export a non-monetary report', expCare.status === 200 && (await expCare.text()).includes('appointments,total,11'))
check('export: invalid report → 400', (await get('export', EXEC, `${q}&report=otro`)).status === 400)
check('export: no token → 401', (await get('export', null, `${q}&report=care`)).status === 401)
const auditSql = w => sql(`select count(*) from audit_logs where tenant_id='${T.id}' and resource_type='management_report' and ${w}`)
check('audit: the export is recorded as EXPORT with row count and money flag', Number(auditSql(`action='EXPORT' and after_summary->>'report'='financial' and (after_summary->>'rows')::int > 10 and after_summary->>'includesMoney'='true'`)) === 1)
check('audit: reads recorded (READ) including hr_manager without money', Number(auditSql(`action='READ' and after_summary->>'report'='hr' and after_summary->>'includesMoney'='false'`)) >= 1 && Number(auditSql(`action='READ' and after_summary->>'report'='financial'`)) >= 2)
check('audit: denied reads are not recorded as successful reads', Number(auditSql(`action='READ' and actor_user_id='${uid('doc@t.test')}'`)) === 0)

// ── Garantías de BD / rendimiento ─────────────────────────────────
check('indexes for the aggregate queries exist (9)', Number(sql(`select count(*) from pg_indexes where indexname like 'idx_rep_%'`)) === 9)
check('the planner uses the dedicated invoice index for the range query', /idx_rep_invoices_issued/.test(sql(`${ctxSql} set enable_seqscan=off; explain select sum(total) from invoices where tenant_id='${T.id}' and facility_id='${F1}' and status in ('issued','paid') and issued_at >= '2026-10-01' and issued_at < '2026-11-01'`)))
check('reports have no tables of their own (read-only)', sql(`select count(*) from pg_tables where schemaname='public' and tablename like 'report%'`) === '0')
check('permissions exist and are in the executive template', sql(`select count(*) from role_permissions rp join permissions p on p.id=rp.permission_id join roles r on r.id=rp.role_id where r.code='executive_manager' and r.tenant_id='${T.id}' and p.code in ('report:read','report:financial')`) === '2')
check('hr_manager role has report:read but not report:financial', sql(`select string_agg(p.code, ',' order by p.code) from role_permissions rp join permissions p on p.id=rp.permission_id join roles r on r.id=rp.role_id where r.code='hr_manager' and r.tenant_id='${T.id}' and p.code like 'report:%'`) === 'report:read')

report()
