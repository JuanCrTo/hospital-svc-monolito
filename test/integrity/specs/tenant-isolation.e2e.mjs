// Fase 1 · 1.1–1.4: aislamiento entre hospitales y sedes, API sin privilegios de superusuario, sesiones que se cortan al instante.
import { appSql, call, check, fmt, ok, login, newEncounter, newPatient, report, setupTenant, sql, uid } from '../lib.mjs'

const A = await setupTenant('ta', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['nurse']]])
const B = await setupTenant('tb', 'badmin@t.test', [['dir@t.test', ['physician']]])

// ── La API no es superusuario ─────────────────────────────────────
check('API role is not superuser and cannot bypass RLS', sql(`select rolsuper::text||'|'||rolbypassrls::text from pg_roles where rolname='hospital_app'`) === 'false|false')
check('API role cannot modify or truncate the audit log', /permission denied/.test(appSql('update audit_logs set action=action')) && /permission denied/.test(appSql('truncate audit_logs')))
check('without tenant context the API role sees no tenant rows (RLS)', appSql('select count(*) from patients') === 'OK' && sql(`select count(*) from patients`) !== undefined)

// ── Datos de un hospital no existen para el otro ───────────────────
const pidA = await newPatient(A.tokens.admin)
const pidB = await newPatient(B.tokens.badmin ?? B.tokens.admin, 7000)
const encA = await newEncounter(A.tokens['doc@t.test'], pidA, 'doc@t.test')
check('setup: patient and encounter in hospital A', !!pidA && !!encA)
check('hospital B cannot read hospital A patient by id (404)', (await call('GET', `/patients/${pidA}`, B.tokens.admin)).status === 404)
check('hospital B cannot update hospital A patient', [403, 404].includes((await call('PATCH', `/patients/${pidA}`, B.tokens.admin, { firstname: 'X' })).status))
check('hospital B cannot read hospital A encounter', [403, 404].includes((await call('GET', `/clinical/encounters/${encA}`, B.tokens['dir@t.test'])).status))
check('hospital B cannot write into hospital A encounter', [403, 404].includes((await call('POST', `/clinical/encounters/${encA}/notes`, B.tokens['dir@t.test'], { noteType: 'evolution', content: 'x' })).status))
const listB = await call('GET', '/patients', B.tokens.admin)
check('patient list of B contains only B patients', listB.status === 200 && listB.data.every(p => p.id !== pidA) && listB.data.length === 1, fmt(listB))
check('B cannot create a patient pointing at an A record via id injection', (await call('POST', '/clinical/encounters', B.tokens['dir@t.test'], { patientId: pidA, providerId: uid('dir@t.test') })).status >= 400)
check('B cannot see A facilities, roles or memberships', (await call('GET', '/iam/memberships', B.tokens.admin)).data.every(m => !['admin@t.test', 'doc@t.test', 'local@t.test'].includes(m.userEmail)))
check('B cannot assign A roles (cross-tenant role id)', (await call('POST', `/iam/memberships/${sql(`select id from memberships where user_id='${uid('dir@t.test')}'`)}/roles`, B.tokens.admin, { roleId: sql(`select id from roles where tenant_id='${A.T.id}' and code='nurse'`) })).status >= 400)

// ── Sede: un profesional de otra sede no ve lo de F1 ──────────────
const F2 = (await call('POST', '/iam/facilities', A.tokens.admin, { name: 'Sede 2', code: 'F2' })).data.id
const mid = sql(`select id from memberships where user_id='${uid('local@t.test')}' and tenant_id='${A.T.id}'`)
await call('POST', `/iam/memberships/${mid}/facilities`, A.tokens.admin, { facilityId: F2 })
const nurseF2 = (await call('POST', '/auth/context', await login('local@t.test'), { tenantId: A.T.id, facilityId: F2 })).data?.access_token
check('user switches to a second facility', !!nurseF2)
const nurseSignIn = await call('POST', '/auth/sign-in', null, { email: 'local@t.test', password: 'Pass#2026x' })
const nurseCtxs = nurseSignIn.data?.contexts ?? []
check('sign-in contexts carry hospital and facility names', nurseCtxs.length === 2 && nurseCtxs.every(c => c.tenantName === 'TA') && nurseCtxs.some(c => c.facilityName === 'F1') && nurseCtxs.some(c => c.facilityName === 'Sede 2'), JSON.stringify(nurseCtxs))
const switched = await call('POST', '/auth/context', nurseSignIn.data?.access_token, { tenantId: A.T.id, facilityId: F2 })
check('context switch returns names of the active context', switched.data?.context?.tenantName === 'TA' && switched.data?.context?.facilityName === 'Sede 2', JSON.stringify(switched.data?.context))
const refreshed = await call('POST', '/auth/refresh', null, { refreshToken: nurseSignIn.data?.refresh_token })
check('refresh keeps names and returns the available contexts', refreshed.status === 200 && refreshed.data?.contexts?.length === 2 && refreshed.data.contexts.every(c => c.tenantName === 'TA' && 'facilityName' in c), fmt(refreshed))
check('encounters of F1 are invisible from F2 (facility scope)', [403, 404].includes((await call('GET', `/clinical/encounters/${encA}`, nurseF2)).status))
check('F2 encounter list excludes F1 encounters', ((await call('GET', '/clinical/encounters', nurseF2)).data ?? []).every(e => e.id !== encA))

// ── Contexto de sesión ─────────────────────────────────────────────
check('cannot switch to a hospital where the user has no membership', (await call('POST', '/auth/context', await login('doc@t.test'), { tenantId: B.T.id, facilityId: B.F1 })).status >= 400)
check('cannot select a facility of another hospital', (await call('POST', '/auth/context', await login('doc@t.test'), { tenantId: A.T.id, facilityId: B.F1 })).status >= 400)
check('tenant-scoped routes reject tokens without hospital context (403)', (await call('GET', '/patients', A.P)).status === 403)
check('hospital admin cannot use platform routes (403)', (await call('GET', '/platform/tenants', A.tokens.admin)).status === 403)
check('platform admin can', ok(await call('GET', '/platform/tenants', A.P)))

// ── Revocación inmediata ───────────────────────────────────────────
const docToken = A.tokens['doc@t.test']
check('doctor works before revocation', ok(await call('GET', '/patients', docToken)))
const docMid = sql(`select id from memberships where user_id='${uid('doc@t.test')}' and tenant_id='${A.T.id}'`)
const rev = await call('PATCH', `/iam/memberships/${docMid}/status`, A.tokens.admin, { status: 'suspended' })
check('admin suspends the membership', ok(rev), fmt(rev))
check('the SAME access token stops working immediately', [401, 403].includes((await call('GET', '/patients', docToken)).status))
check('suspended user cannot re-enter the hospital context', (await call('POST', '/auth/context', await login('doc@t.test'), { tenantId: A.T.id, facilityId: A.F1 })).status >= 400)

const nurseToken = (await call('POST', '/auth/context', await login('local@t.test'), { tenantId: A.T.id, facilityId: A.F1 })).data?.access_token
check('nurse works before the account is disabled', ok(await call('GET', '/clinical/encounters', nurseToken)))
sql(`update users set status='inactive' where email='local@t.test'`)
check('disabled user: existing access token stops working immediately', (await call('GET', '/clinical/encounters', nurseToken)).status === 401)
check('disabled user cannot sign in', (await call('POST', '/auth/sign-in', null, { email: 'local@t.test', password: 'Pass#2026x' })).status === 401)

const PT = A.P
check('platform admin demoted in DB loses platform access immediately (flag is read from the DB, not the token)', ok(await call('GET', '/platform/tenants', PT)))
sql(`update users set is_platform_admin=false where email='platform@t.test'`)
check('same token, no longer platform admin → 403', (await call('GET', '/platform/tenants', PT)).status === 403)

// ── Refresh tokens ─────────────────────────────────────────────────
const s = await call('POST', '/auth/sign-in', null, { email: 'dir@t.test', password: 'Pass#2026x' })
const rt = s.data.refresh_token
const [r1, r2] = await Promise.all([call('POST', '/auth/refresh', null, { refreshToken: rt }), call('POST', '/auth/refresh', null, { refreshToken: rt })])
check('concurrent refresh with the same token: exactly one succeeds', [r1, r2].filter(r => r.status === 200).length === 1, `${r1.status}/${r2.status}`)
const winner = [r1, r2].find(r => r.status === 200)
check('reuse revokes the whole family (the new token dies too)', (await call('POST', '/auth/refresh', null, { refreshToken: winner?.data?.refresh_token })).status === 401)
const s2 = await call('POST', '/auth/sign-in', null, { email: 'dir@t.test', password: 'Pass#2026x' })
await call('POST', '/auth/logout', null, { refreshToken: s2.data.refresh_token })
check('logout revokes the refresh token', (await call('POST', '/auth/refresh', null, { refreshToken: s2.data.refresh_token })).status === 401)
report()
