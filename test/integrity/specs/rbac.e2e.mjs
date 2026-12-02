// Fase 1 · punto 2: RBAC deny-by-default, anti-escalada, separación de funciones (asignación y ejecución) y protección del administrador.
import { appSql, call, receiveLot, check, fmt, ok, login, newEncounter, newPatient, report, rxLine, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('rb', 'admin@t.test', [
  ['sec@t.test', ['it_security_admin']],
  ['doc@t.test', ['physician']],
  ['local@t.test', ['pharmacist']],
  ['billing@t.test', ['billing_clerk']],
  ['cashier@t.test', ['cashier']]
])
const T = A.tokens
const roles = (await call('GET', '/iam/roles', T.admin)).data
const R = c => roles.find(r => r.code === c)?.id
const mid = email => sql(`select id from memberships where user_id='${uid(email)}' and tenant_id='${A.T.id}'`)

// ── Deny by default ───────────────────────────────────────────────
await call('POST', '/iam/memberships', T.admin, { email: 'dir@t.test', roleIds: [] })
const dirMid = mid('dir@t.test')
await call('POST', `/iam/memberships/${dirMid}/facilities`, T.admin, { facilityId: A.F1 })
const dirToken = (await call('POST', '/auth/context', await login('dir@t.test'), { tenantId: A.T.id, facilityId: A.F1 })).data?.access_token
check('member without roles: every protected route is 403', [(await call('GET', '/patients', dirToken)).status, (await call('GET', '/iam/roles', dirToken)).status, (await call('GET', '/billing/invoices', dirToken)).status].every(s => s === 403))
check('cashier can take payments but cannot read clinical data', (await call('GET', '/clinical/encounters', T['cashier@t.test'])).status === 403)
check('physician cannot administer roles or users', (await call('POST', '/iam/roles', T['doc@t.test'], { name: 'X', code: 'x_role', permissions: ['patient:read'] })).status === 403)
check('physician cannot read the audit log', (await call('GET', '/audit/logs', T['doc@t.test'])).status === 403)
check('billing clerk cannot prescribe or dispense', (await call('POST', '/pharmacy/prescriptions', T['billing@t.test'], { encounterId: '00000000-0000-4000-8000-000000000000', lines: [rxLine('00000000-0000-4000-8000-000000000000')] })).status === 403)
check('unauthenticated request → 401', (await call('GET', '/patients', null)).status === 401)

// ── Anti-escalada ─────────────────────────────────────────────────
const SEC = T['sec@t.test']
const mine = (await call('GET', '/iam/permissions', SEC)).data ?? []
check('security admin lists permissions', Array.isArray(mine) && mine.length > 50)
const esc = await call('POST', '/iam/roles', SEC, { name: 'Escalada', code: 'escalada', permissions: ['billing:write', 'prescription:write'] })
check('cannot create a role granting permissions the creator does not hold (403)', esc.status === 403, fmt(esc))
const adminRoleId = R('tenant_admin')
check('non-admin cannot assign the tenant_admin role (403)', (await call('POST', `/iam/memberships/${mid('doc@t.test')}/roles`, SEC, { roleId: adminRoleId })).status >= 400)
check('non-admin cannot suspend or modify a tenant administrator (403)', (await call('PATCH', `/iam/memberships/${mid('admin@t.test')}/status`, SEC, { status: 'suspended' })).status === 403)
const adminMid = mid('admin@t.test')
check('administrator cannot remove their own access (lock-out protection)', (await call('PATCH', `/iam/memberships/${adminMid}/status`, T.admin, { status: 'suspended' })).status >= 400)
const dirSusp = await call('PATCH', `/iam/memberships/${dirMid}/status`, T.admin, { status: 'suspended', reason: 'Licencia por 30 días' })
check('status change accepts a reason and records it in the audit trail', ok(dirSusp) && Number(await sql(`select count(*) from audit_logs where resource_id='${dirMid}' and after_summary->>'reason'='Licencia por 30 días'`)) >= 1, fmt(dirSusp))
check('status reason shorter than 5 chars is rejected (400)', (await call('PATCH', `/iam/memberships/${dirMid}/status`, T.admin, { status: 'active', reason: 'x' })).status === 400)
await call('PATCH', `/iam/memberships/${dirMid}/status`, T.admin, { status: 'active' })
const custom = await call('POST', '/iam/roles', T.admin, { name: 'Solo lectura', code: 'solo_lectura', permissions: ['patient:read'] })
check('administrator creates a custom role', ok(custom), fmt(custom))
check('a tenant role cannot reuse a system role code', (await call('POST', '/iam/roles', T.admin, { name: 'Falso admin', code: 'tenant_admin', permissions: ['patient:read'] })).status >= 400)

// ── Separación de funciones al asignar ────────────────────────────
const sod1 = await call('POST', `/iam/memberships/${mid('doc@t.test')}/roles`, T.admin, { roleId: R('pharmacist') })
check('SoD: prescriber + dispenser on the same person → 409', sod1.status === 409 && /dispensing:write|prescription:write/.test(sod1.message ?? ''), fmt(sod1))
const sod2 = await call('POST', `/iam/memberships/${mid('billing@t.test')}/roles`, T.admin, { roleId: R('claims_auditor') })
check('SoD: billing + glosa responder → 409', sod2.status === 409 && /claims:respond/.test(sod2.message ?? ''), fmt(sod2))
const sod3 = await call('POST', `/iam/memberships/${mid('billing@t.test')}/roles`, T.admin, { roleId: R('authorization_officer') })
check('SoD: billing + authorization approver → 409', sod3.status === 409, fmt(sod3))
const badRole = await call('POST', '/iam/roles', T.admin, { name: 'Todopoderoso', code: 'todopoderoso', permissions: ['prescription:write', 'dispensing:write'] })
check('SoD: a custom role cannot bundle prescribe + dispense', [400, 409].includes(badRole.status) && /incompatible/.test(badRole.message ?? ''), fmt(badRole))
const grow = await call('PATCH', `/iam/roles/${custom.data?.id}`, T.admin, { permissions: ['patient:read', 'prescription:write', 'dispensing:write'] })
check('SoD: editing a role cannot create the conflict either', [400, 409].includes(grow.status) && /incompatible/.test(grow.message ?? ''), fmt(grow))

// ── Separación de funciones al ejecutar ───────────────────────────
// El administrador (tenant_admin) tiene todos los permisos, pero no puede dispensar lo que él mismo prescribió.
const adminPid = await newPatient(T.admin)
const medId = (await call('POST', '/pharmacy/medications', T.admin, { code: 'MED1', name: 'Medicamento 1', activeIngredient: 'Principio uno', concentration: '10 mg', unitOfMeasure: 'tableta' })).data?.id
await receiveLot(T.admin, medId, 'L1', '2031-01-01', 20)
const encId = (await call('POST', '/clinical/encounters', T.admin, { patientId: adminPid, providerId: uid('admin@t.test') })).data?.id
const rx = await call('POST', '/pharmacy/prescriptions', T.admin, { encounterId: encId, lines: [rxLine(medId)] })
check('administrator prescribes', ok(rx), fmt(rx))
const selfDispense = await call('POST', `/pharmacy/prescriptions/${rx.data?.id}/dispense`, T.admin)
check('runtime SoD: the prescriber (even tenant_admin) cannot dispense their own prescription (403)', selfDispense.status === 403, fmt(selfDispense))
check('another person with dispensing:write can', ok(await call('POST', `/pharmacy/prescriptions/${rx.data?.id}/dispense`, T['local@t.test'])))

// ── Privilegios de la base ────────────────────────────────────────
check('role/permission tables cannot be rewritten by the API role without going through the service (no TRUNCATE)', /permission denied/.test(appSql('truncate role_permissions')))
report()
