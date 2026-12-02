// Fase 1 · punto 3: cambio y auditoría en la MISMA transacción — si el registro de auditoría falla, el cambio se revierte.
import { call, check, ctx, fmt, ok, report, setupTenant, sql, uid } from '../lib.mjs'

const count = (table, where = 'true') => Number(sql(`select count(*) from ${table} where ${where}`))
const audits = type => count('audit_logs', `resource_type='${type}'`)

// Falla inyectada: un trigger rechaza la auditoría de los tipos listados en audit_fail.
sql(`create table if not exists audit_fail (t text primary key); grant select on audit_fail to hospital_app;
create or replace function audit_fail_check() returns trigger language plpgsql as \\$\\$ begin
  if exists (select 1 from audit_fail where t = NEW.resource_type) then raise exception 'injected audit failure for %', NEW.resource_type; end if;
  return NEW; end \\$\\$;
drop trigger if exists trg_zz_audit_fail on audit_logs;
create trigger trg_zz_audit_fail before insert on audit_logs for each row execute function audit_fail_check()`)
const failOn = (...types) => { sql('delete from audit_fail'); for (const t of types) sql(`insert into audit_fail values ('${t}')`) }
const heal = () => sql('delete from audit_fail')

/** Con la auditoría rota la operación falla sin dejar rastro; al sanar, cambio y auditoría se guardan juntos. */
async function atomic(name, types, op, snapshot) {
  const before = snapshot()
  const auditBefore = types.map(audits)
  failOn(...types)
  const r1 = await op()
  check(`${name}: fails when its audit cannot be written`, r1.status >= 500, fmt(r1))
  check(`${name}: nothing persisted (rolled back)`, JSON.stringify(snapshot()) === JSON.stringify(before), `${JSON.stringify(before)} -> ${JSON.stringify(snapshot())}`)
  heal()
  const r2 = await op()
  check(`${name}: succeeds once audit works`, ok(r2), fmt(r2))
  check(`${name}: change and audit recorded together`, types.every((t, i) => audits(t) > auditBefore[i]) && JSON.stringify(snapshot()) !== JSON.stringify(before))
  return r2
}

const { T, F1, tokens } = await setupTenant('tx', 'admin@t.test', [['billing@t.test', ['physician', 'nurse', 'admissions', 'lab_technician', 'hr_manager', 'contracts_manager']]])
const A = tokens.admin
let S = tokens['billing@t.test']

// ── IAM ──────────────────────────────────────────────────────────
await atomic('create facility', ['facility'], () => call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' }), () => count('facilities', `tenant_id='${T.id}'`))
await atomic('create role', ['role'], () => call('POST', '/iam/roles', A, { name: 'Custom', code: 'custom_tx', permissions: ['patient:read'] }), () => count('roles', `code='custom_tx'`))
const mid2 = (await call('POST', '/iam/memberships', A, { email: 'claims@t.test', roleIds: [] })).data.id
const nurseRole = sql(`select id from roles where tenant_id='${T.id}' and code='nurse'`)
await atomic('assign role to membership', ['membership'], () => call('POST', `/iam/memberships/${mid2}/roles`, A, { roleId: nurseRole }), () => [count('membership_roles', `membership_id='${mid2}'`), sql(`select permissions_version from memberships where id='${mid2}'`)])

// ── Asistencial ──────────────────────────────────────────────────
const patientBody = n => ({ identificationType: 'cedula', identification: String(n), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })
const pat = await atomic('register patient', ['patient'], () => call('POST', '/patients', A, patientBody(1001)), () => count('patients', `identification='1001'`))
const pid = pat.data?.id
const enc = await atomic('open encounter', ['encounter'], () => call('POST', '/clinical/encounters', S, { patientId: pid, providerId: uid('billing@t.test') }), () => count('encounters', `patient_id='${pid}'`))
const ord = (await call('POST', '/clinical/orders', S, { encounterId: enc.data.id, orderType: 'lab', code: '902210', name: 'Hemograma' })).data
await atomic('lab result (+ order starts in_progress)', ['lab_result'],
  () => call('POST', `/clinical/orders/${ord.id}/lab-results`, S, { analyteCode: 'HGB', analyteName: 'Hemoglobina', value: '13.5' }),
  () => [count('lab_results', `order_id='${ord.id}'`), sql(`select status from clinical_orders where id='${ord.id}'`)])
check('order status change audited in the same transaction', count('audit_logs', `resource_type='clinical_order' and after_summary->>'status'='in_progress' and resource_id='${ord.id}'`) === 1)
const visit = await atomic('emergency registration', ['emergency_visit'],
  () => call('POST', '/emergency/visits', S, { patientId: pid, arrivalMode: 'propios_medios', chiefComplaint: 'Dolor torácico' }),
  () => count('emergency_visits', `patient_id='${pid}'`))
const vid = visit.data?.id
await atomic('triage', ['emergency_visit'], () => call('POST', `/emergency/visits/${vid}/triages`, S, { level: 2 }),
  () => [count('emergency_triages', `visit_id='${vid}'`), sql(`select status||coalesce(triage_level::text,'') from emergency_visits where id='${vid}'`)])
await atomic('cancel visit (state transition)', ['emergency_visit'], () => call('POST', `/emergency/visits/${vid}/cancel`, S, { reason: 'Paciente se retiró voluntariamente' }),
  () => sql(`select status from emergency_visits where id='${vid}'`))

// ── Administrativo / financiero ───────────────────────────────────
await atomic('create employee', ['employee'], () => call('POST', '/employees', S, { documentType: 'CC', documentNumber: '555', firstName: 'Eva', lastName: 'Ruiz', positionTitle: 'Enfermera', contractType: 'termino_indefinido', hireDate: '2026-01-02', workSchedule: 'tiempo_completo' }),
  () => count('employees', `document_number='555'`))
const payer = await atomic('create payer', ['payer'], () => call('POST', '/payers', S, { code: 'eps001', nit: '800088702', verificationDigit: '2', name: 'Salud Total EPS', type: 'eps_contributivo', regime: 'contributivo', paymentTermDays: 30 }),
  () => count('payers', `code='EPS001'`))
await atomic('update payer', ['payer'], () => call('PATCH', `/payers/${payer.data.id}`, S, { name: 'Salud Total EPS S.A.' }), () => sql(`select name from payers where id='${payer.data.id}'`))
const plus = d => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10)
await atomic('create agreement', ['agreement'], () => call('POST', '/agreements', S, { code: 'CONV-TX', name: 'Evento', payerId: payer.data.id, modality: 'evento', regime: 'contributivo', validFrom: '2026-01-01', validTo: plus(40), baseManual: 'soat' }),
  () => count('agreements', `code='CONV-TX'`))

const integ = await call('GET', '/audit/integrity', A)
check('hash chain still valid after rolled-back audits', integ.data?.chain?.valid === true, JSON.stringify(integ.data?.chain))
sql('drop trigger if exists trg_zz_audit_fail on audit_logs')
void ctx
void F1
report()
