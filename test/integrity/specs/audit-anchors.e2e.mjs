// Fase 1 · punto 3: anclaje externo del último hash (detecta borrado o reescritura de los registros más recientes).
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { appSql, call, check, fmt, login, report, sql } from '../lib.mjs'
const FILE = fileURLToPath(new URL('../.output/anchors.jsonl', import.meta.url))
rmSync(FILE, { force: true })
const lines = () => (existsSync(FILE) ? readFileSync(FILE, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [])

const P = await login('platform@t.test')
const T = (await call('POST', '/platform/tenants', P, { name: 'AN', slug: 'an', initialFacility: { name: 'F1', code: 'F1' }, adminEmail: 'admin@t.test' })).data
const A = await login('admin@t.test')
for (let i = 0; i < 3; i++) await call('POST', '/iam/facilities', A, { name: `X${i}`, code: `X${i}` })

const run1 = await call('POST', '/platform/audit/anchors', P)
check('anchor now publishes the head of every chain', run1.status === 200 && run1.data?.anchored === Number(sql(`select count(distinct chain_key) from audit_logs`)) + 1 && run1.data.published.includes('file'), fmt(run1))
const published = lines()
check('external file got one JSON line with seq + hash (no content)', published.length === 1 && published[0].heads.every(h => h.seq > 0 && /^[0-9a-f]{64}$/.test(h.hash) && Object.keys(h).sort().join() === 'chain,hash,seq,table'), JSON.stringify(published).slice(0, 300))
const tenantHead = published[0]?.heads.find(h => h.chain === T.id)
check('tenant chain anchored at its current head', !!tenantHead && String(tenantHead.seq) === sql(`select max(chain_seq) from audit_logs where chain_key='${T.id}'`), JSON.stringify(tenantHead))
check('anchor stored in DB with destination', sql(`select count(*) from audit_anchors where published_to='file'`) === String(run1.data?.anchored))
const run2 = await call('POST', '/platform/audit/anchors', P)
check('nothing new → no duplicate anchors', run2.data?.anchored === 0 && lines().length === 1, fmt(run2))
let ver = await call('GET', '/platform/audit/anchors/verify', P)
check('verification passes while the chain is intact', ver.data?.valid === true && ver.data.anchorsChecked === run1.data?.anchored, fmt(ver))
check('hospital admin cannot use anchor endpoints', (await call('GET', '/platform/audit/anchors', A)).status === 403 && (await call('POST', '/platform/audit/anchors', A)).status === 403)
check('API role cannot modify anchors', /permission denied/.test(appSql('delete from audit_anchors')) && /permission denied/.test(appSql('update audit_anchors set row_hash=row_hash')))

const head = Number(tenantHead.seq)
sql(`alter table audit_logs disable trigger trg_audit_logs_immutable; delete from audit_logs where chain_key='${T.id}' and chain_seq >= ${head - 1}; alter table audit_logs enable trigger trg_audit_logs_immutable`)
check('without anchors, deleting the tail looks valid (the gap this closes)', (await call('GET', `/platform/audit/integrity?tenantId=${T.id}`, P)).data?.valid === true)
ver = await call('GET', '/platform/audit/anchors/verify', P)
check('anchors detect the deleted tail (missing)', ver.data?.valid === false && ver.data.problems.some(p => p.chain === T.id && p.seq === head && p.problem === 'missing'), fmt(ver))
const secHead = published[0].heads.find(h => h.table === 'security_events')
sql(`alter table security_events disable trigger trg_security_events_immutable; update security_events set row_hash=repeat('0',64) where chain_key='security' and chain_seq=${secHead.seq}; alter table security_events enable trigger trg_security_events_immutable`)
ver = await call('GET', '/platform/audit/anchors/verify', P)
check('anchors detect a rewritten record (hash_mismatch)', ver.data?.problems.some(p => p.table === 'security_events' && p.problem === 'hash_mismatch'), fmt(ver))
sql(`alter table audit_anchors disable trigger trg_audit_anchors_immutable; delete from audit_anchors; alter table audit_anchors enable trigger trg_audit_anchors_immutable`)
check('external copy survives even if DB anchors are wiped', lines().length === 1 && lines()[0].heads.some(h => h.chain === T.id && h.seq === head))
report()
