// Monitoreo de almacenamiento: cuota/créditos con umbrales, totales por hospital, huérfanos y avisos (solo plataforma).
import { BASE, appSql, call, check, fmt, login, newEncounter, newPatient, report, setupTenant, sql } from '../lib.mjs'

const P = await login('platform@t.test')
const A = await setupTenant('sm', 'admin@t.test', [['doc@t.test', ['physician']]])
const DOC = A.tokens['doc@t.test']
const pid = await newPatient(A.tokens.admin)
await newEncounter(DOC, pid, 'doc@t.test')
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')
async function upload(token, patientId) {
  const fd = new FormData()
  fd.append('category', 'consent')
  fd.append('title', 'Consentimiento')
  fd.append('file', new Blob([pdf], { type: 'application/pdf' }), 'doc.pdf')
  const res = await fetch(`${BASE}/patients/${patientId}/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  const json = await res.json().catch(() => null)
  return { status: res.status, data: json?.data, message: json?.message }
}
const d1 = await upload(DOC, pid)
const d2 = await upload(DOC, pid)
check('setup: two documents uploaded', d1.status === 201 && d2.status === 201, fmt(d1))
const voided = await call('POST', `/patients/${pid}/documents/${d2.data?.id}/void`, DOC, { reason: 'Cargado por error en el paciente equivocado' })
check('setup: one document voided', [200, 201, 204].includes(voided.status), fmt(voided))

// Permisos: solo plataforma.
check('hospital admin cannot read the storage report', (await call('GET', '/platform/storage', A.tokens.admin)).status === 403)
check('hospital admin cannot run the storage check', (await call('POST', '/platform/storage/run', A.tokens.admin, {})).status === 403)
check('anonymous cannot read the storage report', (await call('GET', '/platform/storage', null)).status === 401)

const empty = await call('GET', '/platform/storage', P)
check('no report before the first run (schedule disabled by default)', empty.status === 200 && empty.data?.latest === null && empty.data.history.length === 0, fmt(empty))

const run = await call('POST', '/platform/storage/run', P, {})
const r = run.data ?? {}
const metric = k => r.metrics?.find(m => m.key === k)
check('manual run succeeds with fake provider', run.status === 200 && r.trigger === 'manual' && r.provider === 'fake' && r.scheduleEnabled === false, fmt(run))
check('credits 21/25 = 84% → warning', metric('credits')?.percent === 84 && metric('credits')?.level === 'warning', JSON.stringify(r.metrics))
check('bandwidth vs configured quota 99% → critical', metric('bandwidth')?.percent === 99 && metric('bandwidth')?.level === 'critical' && metric('bandwidth')?.limitSource === 'config')
check('storage without quota → no percent, no alert', metric('storage')?.percent === null && metric('storage')?.level === 'ok')
check('orphans counted and grouped by hospital folder only', r.orphansChecked === true && r.orphanCount === 3 && r.orphanFolders?.[0]?.folder === 'hospital/fake-orphans' && r.orphanFolders[0].count === 3, JSON.stringify(r.orphanFolders))
check('alerts: quota warning + quota critical + orphans; status critical', r.status === 'critical' && r.alerts?.map(a => `${a.kind}:${a.level}`).sort().join() === 'orphans:warning,quota:critical,quota:warning', JSON.stringify(r.alerts))
const t = r.tenants?.find(x => x.tenantId === A.T.id) ?? r.tenants?.[0]
check('tenant totals: 1 active + 1 voided file with bytes', r.tenants?.length === 1 && t?.activeFiles === 1 && t.voidedFiles === 1 && t.activeBytes === pdf.length && t.voidedBytes === pdf.length && t.expiredFiles === 0, JSON.stringify(r.tenants))

check('run saved in storage_monitor_runs', sql(`select count(*)||':'||max(status)||':'||max(trigger) from storage_monitor_runs`) === '1:critical:manual')
const stored = sql(`select metrics::text||tenants::text||orphan_folders::text||alerts::text from storage_monitor_runs`)
check('stored report has no patient ids nor file public ids', !stored.includes(pid) && !stored.includes('/patients/'), stored.slice(0, 200))
const latest = await call('GET', '/platform/storage', P)
check('latest report returned to platform', latest.data?.latest?.id === r.id && latest.data.history.length === 1, fmt(latest))

// Un archivo registrado no es huérfano: se le asigna el public_id de uno de los falsos.
if (d1.data?.id) sql(`set session_replication_role=replica; update patient_documents set public_id='hospital/fake-orphans/orphan-0' where id='${d1.data?.id}'`)
const run2 = await call('POST', '/platform/storage/run', P, {})
check('registered file no longer counted as orphan', run2.data?.orphanCount === 2, fmt(run2))
const run3 = await call('POST', '/platform/storage/run', P, { checkOrphans: false })
check('usage-only run skips orphan scan (no orphan alert)', run3.status === 200 && run3.data.orphansChecked === false && run3.data.orphanCount === null && !run3.data.alerts.some(a => a.kind === 'orphans'), fmt(run3))
check('invalid body rejected', (await call('POST', '/platform/storage/run', P, { checkOrphans: 'yes' })).status === 400)
check('history newest first', (await call('GET', '/platform/storage', P)).data?.history.map(h => h.orphanCount).join() === ',2,3')

// Garantías en la BD.
check('API role cannot modify or delete runs', /permission denied|not allowed|immutable/i.test(appSql('update storage_monitor_runs set status=\'ok\'')) && /permission denied|not allowed|immutable/i.test(appSql('delete from storage_monitor_runs')))
check('API role without platform context sees no runs (RLS)', sql('set role hospital_app; select count(*) from storage_monitor_runs').split('\n').pop() === '0')
report()
