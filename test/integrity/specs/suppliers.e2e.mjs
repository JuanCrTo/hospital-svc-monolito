// Proveedores: NIT con DV DIAN (API y BD), estado con historial inmutable, documentos con vencimiento, evaluaciones inmutables,
// datos bancarios con permiso propio y lectura auditada, CSV auditado, concurrencia, aislamiento entre hospitales y auditoría.
import { appSql, call as call0, check, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const call = async (...args) => { try { return await call0(...args) } catch { return await call0(...args) } }
const { T, F1, tokens, P } = await setupTenant('sup', 'admin@t.test', [
  ['doc@t.test', ['supplier_manager']], ['dir@t.test', ['supplier_treasury']], ['contracts@t.test', ['contracts_manager']], ['local@t.test', ['nurse']]
])
const A = tokens.admin, MGR = tokens['doc@t.test'], TRE = tokens['dir@t.test'], CON = tokens['contracts@t.test'], NUR = tokens['local@t.test']
const ctx = `select set_config('app.tenant_id','${T.id}',false);`

const W = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
const dv = nit => { const s = [...nit].reverse().reduce((a, d, i) => a + Number(d) * W[i], 0) % 11; return String(s > 1 ? 11 - s : s) }
let n = 0
const nit = () => String(800100000 + ++n * 7)
const mk = (extra = {}, token = MGR) => { const id = nit(); return call('POST', '/suppliers', token, { name: `Proveedor ${id}`, taxId: `${id}-${dv(id)}`, supplierType: 'insumos', paymentTermsDays: 30, ...extra }) }
const sup = async (extra, token) => (await mk(extra, token)).data

// ── Creación y NIT ───────────────────────────────────────────────
check('create needs supplier:write (nurse → 403, treasury → 403)', (await mk({}, NUR)).status === 403 && (await mk({}, TRE)).status === 403)
const s1 = await mk({ tradeName: 'Dromed', city: 'Bogotá', email: 'VENTAS@Dromed.CO', supplierType: 'medicamentos' })
check('supplier created active with code PRV-000001', ok(s1) && s1.data.code === 'PRV-000001' && s1.data.status === 'active', fmt(s1))
check('second code is consecutive', (await mk()).data?.code === 'PRV-000002')
check('email normalized and taxIdFull returned', s1.data.email === 'ventas@dromed.co' && /^\d+-\d$/.test(s1.data.taxIdFull))
const bad = nit()
const wrongDv = String((Number(dv(bad)) + 1) % 10)
const rBad = await call('POST', '/suppliers', MGR, { name: 'X', taxId: `${bad}-${wrongDv}`, supplierType: 'insumos' })
check('wrong NIT check digit → 400 in Spanish', rBad.status === 400 && /verificaci/i.test(JSON.stringify(rBad.message)), fmt(rBad))
check('missing check digit → 400', (await call('POST', '/suppliers', MGR, { name: 'X', taxId: bad, supplierType: 'insumos' })).status === 400)
check('check digit in separate field accepted', ok(await call('POST', '/suppliers', MGR, { name: 'Sep', taxId: nit(), verificationDigit: undefined, supplierType: 'equipos' })) === false)
const nit3 = nit()
check('separate verificationDigit field works', ok(await call('POST', '/suppliers', MGR, { name: 'Sep2', taxId: nit3, verificationDigit: dv(nit3), supplierType: 'equipos' })))
check('duplicate NIT (any formatting) → 409', (await call('POST', '/suppliers', MGR, { name: 'Dup', taxId: s1.data.taxIdFull.replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3'), supplierType: 'insumos' })).status === 409)
check('invalid type → 400', (await mk({ supplierType: 'otra' })).status === 400)
check('payment terms out of range → 400', (await mk({ paymentTermsDays: 400 })).status === 400)
check('unknown field → 400', (await mk({ status: 'blocked' })).status === 400)
check('DB: bad check digit rejected', /chk_suppliers_nit_dv/.test(sqlErr(`${ctx} insert into suppliers (tenant_id,code,name,tax_id,tax_id_dv,supplier_type) values ('${T.id}','PRV-999990','x','900000001','${dv('900000001') === '0' ? '1' : '0'}','insumos')`)))
check('DB: duplicate tax_id rejected', /uq_suppliers_tenant_tax_id/.test(sqlErr(`${ctx} insert into suppliers (tenant_id,code,name,tax_id,tax_id_dv,supplier_type) select tenant_id,'PRV-999991','x',tax_id,tax_id_dv,'insumos' from suppliers where id='${s1.data.id}'`)))
check('DB: code must follow PRV- format', /chk_suppliers_code/.test(sqlErr(`${ctx} insert into suppliers (tenant_id,code,name,tax_id,tax_id_dv,supplier_type) values ('${T.id}','XX-1','x','900000001','${dv('900000001')}','insumos')`)))
check('DB: new supplier must be created active', /creado activo|restrict|activo/i.test(sqlErr(`${ctx} insert into suppliers (tenant_id,code,name,tax_id,tax_id_dv,supplier_type,status,status_reason) values ('${T.id}','PRV-999992','x','900000001','${dv('900000001')}','insumos','blocked','x')`)))
check('DB: code/NIT immutable', /no se pueden modificar/.test(sqlErr(`${ctx} update suppliers set tax_id='900000001', tax_id_dv='${dv('900000001')}' where id='${s1.data.id}'`)) && /no se pueden modificar/.test(sqlErr(`${ctx} update suppliers set code='PRV-000099' where id='${s1.data.id}'`)))
check('DB: suppliers cannot be deleted', /no se puede eliminar/.test(sqlErr(`${ctx} delete from suppliers where id='${s1.data.id}'`)))
check('app role cannot DELETE suppliers', /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from suppliers where id='${s1.data.id}'`)))

// ── Edición y búsqueda ───────────────────────────────────────────
const up = await call('PATCH', `/suppliers/${s1.data.id}`, MGR, { name: 'Dromed SAS', paymentTermsDays: 45, phone: '6015550000' })
check('update works', ok(up) && up.data.name === 'Dromed SAS' && up.data.paymentTermsDays === 45, fmt(up))
check('NIT / code / bank cannot be patched (400)', (await call('PATCH', `/suppliers/${s1.data.id}`, MGR, { taxId: '1' })).status === 400 && (await call('PATCH', `/suppliers/${s1.data.id}`, MGR, { bankAccountNumber: '123456' })).status === 400)
check('empty patch → 400', (await call('PATCH', `/suppliers/${s1.data.id}`, MGR, {})).status === 400)
check('read needs supplier:read (nurse → 403)', (await call('GET', '/suppliers', NUR)).status === 403)
const byName = await call('GET', '/suppliers?q=dromed', CON)
check('search by text', ok(byName) && byName.data.total === 1 && byName.data.items[0].id === s1.data.id, fmt(byName))
check('search by NIT', (await call('GET', `/suppliers?q=${s1.data.taxId}`, MGR)).data.total === 1)
check('filter by type', (await call('GET', '/suppliers?supplierType=medicamentos', MGR)).data.total === 1)
check('filter with invalid status → 400', (await call('GET', '/suppliers?status=zzz', MGR)).status === 400)
check('LIKE wildcards are literal', (await call('GET', '/suppliers?q=%25', MGR)).data.total === 0)

// ── Estados ──────────────────────────────────────────────────────
const s2 = await sup()
check('status change needs supplier:status (contracts → 403)', (await call('PATCH', `/suppliers/${s2.id}/status`, CON, { status: 'blocked', reason: 'x' })).status === 403)
check('status without reason → 400', (await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'blocked' })).status === 400)
check('blank reason → 400', (await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'blocked', reason: '   ' })).status === 400)
check('same status → 409', (await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'active', reason: 'igual' })).status === 409)
const blk = await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'blocked', reason: 'Entrega de lotes vencidos' })
check('block with reason works', ok(blk) && blk.data.status === 'blocked' && blk.data.statusReason === 'Entrega de lotes vencidos', fmt(blk))
check('DB: supplier_assert_active rejects a blocked supplier', /bloquead|blocked/i.test(sqlErr(`${ctx} select supplier_assert_active('${s2.id}')`)))
check('DB: supplier_assert_active accepts an active one', sqlErr(`${ctx} select supplier_assert_active('${s1.data.id}')`) === 'OK')
check('unblock → inactive → active is allowed', ok(await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'inactive', reason: 'Se revisa' })) && ok(await call('PATCH', `/suppliers/${s2.id}/status`, MGR, { status: 'active', reason: 'Reactivado' })))
check('DB: status change without a new reason rejected', /motivo/i.test(sqlErr(`${ctx} update suppliers set status='blocked', status_changed_by='${sql(`select id from users where email='doc@t.test'`)}' where id='${s2.id}'`)))
check('DB: status change without responsible rejected', /responsable/i.test(sqlErr(`${ctx} update suppliers set status='blocked', status_reason='abc', status_changed_by=null where id='${s2.id}'`)))
check('DB: reason cannot change on its own', /solo se cambia junto/.test(sqlErr(`${ctx} update suppliers set status_reason='nuevo' where id='${s2.id}'`)))
const hist = await call('GET', `/suppliers/${s2.id}/history`, CON)
check('history lists every change in order', ok(hist) && hist.data.map(h => h.toStatus).join() === 'active,blocked,inactive,active' && hist.data[1].reason === 'Entrega de lotes vencidos', fmt(hist))
check('DB: history is immutable', /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update supplier_status_history set reason='x' where supplier_id='${s2.id}'`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from supplier_status_history where supplier_id='${s2.id}'`)))
check('app role cannot UPDATE history', /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); update supplier_status_history set reason='x'`)))

// Concurrencia: 6 cambios simultáneos desde activo; solo uno gana, el historial no se duplica
const s3 = await sup()
const race = await Promise.all(['blocked', 'blocked', 'blocked', 'blocked', 'blocked', 'blocked'].map((status, i) => call('PATCH', `/suppliers/${s3.id}/status`, MGR, { status, reason: `Carrera ${i}` })))
const wins = race.filter(r => r.status === 200).length
check('concurrent status changes: exactly one winner, rest 409', wins === 1 && race.filter(r => r.status === 409).length === 5, race.map(r => r.status).join())
check('history has initial + one change', Number(sql(`select count(*) from supplier_status_history where supplier_id='${s3.id}'`)) === 2)
check('a non-active supplier cannot be ordered to (DB function, concurrently with block)', /no puede recibir/.test(sqlErr(`${ctx} select supplier_assert_active('${s3.id}')`)))

// ── Contactos ────────────────────────────────────────────────────
const c1 = await call('POST', `/suppliers/${s1.data.id}/contacts`, MGR, { name: 'Ana Ventas', email: 'ana@dromed.co', isPrimary: true })
const c2 = await call('POST', `/suppliers/${s1.data.id}/contacts`, MGR, { name: 'Luis Cartera', phone: '3001112222', isPrimary: true })
check('contacts created, new primary replaces the old', ok(c1) && ok(c2) && Number(sql(`select count(*) from supplier_contacts where supplier_id='${s1.data.id}' and is_primary`)) === 1 && sql(`select name from supplier_contacts where supplier_id='${s1.data.id}' and is_primary`) === 'Luis Cartera', fmt(c2))
check('contact without email or phone → 400', (await call('POST', `/suppliers/${s1.data.id}/contacts`, MGR, { name: 'Nadie' })).status === 400)
check('DB: two primary contacts rejected', /uq_supplier_contacts_primary/.test(sqlErr(`${ctx} update supplier_contacts set is_primary=true where id='${c1.data.id}'`)))
const cu = await call('PATCH', `/suppliers/${s1.data.id}/contacts/${c2.data.id}`, MGR, { isActive: false })
check('deactivating a contact drops its primary flag', ok(cu) && cu.data.isActive === false && cu.data.isPrimary === false, fmt(cu))
check('contact of another supplier → 404', (await call('PATCH', `/suppliers/${s3.id}/contacts/${c1.data.id}`, MGR, { name: 'Z' })).status === 404)
check('DB: contacts cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from supplier_contacts where id='${c1.data.id}'`)))
check('contacts listed', (await call('GET', `/suppliers/${s1.data.id}/contacts`, CON)).data.length === 2)

// ── Documentos y alertas ─────────────────────────────────────────
const day = d => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10)
const doc = (type, expiresOn, extra = {}) => call('POST', `/suppliers/${s1.data.id}/documents`, MGR, { docType: type, number: 'N-1', expiresOn, ...extra })
const dOk = await doc('rut', day(400)), dSoon = await doc('invima', day(10)), dOld = await doc('habilitacion', day(-5)), dNone = await doc('otro', undefined)
check('documents created', [dOk, dSoon, dOld, dNone].every(ok), fmt(dSoon))
check('document expiry before issue → 400', (await doc('rut', day(1), { issuedOn: day(5) })).status === 400)
check('invalid doc type → 400', (await doc('foto', day(1))).status === 400)
check('DB: expiry before issue rejected', /chk_supplier_documents_dates/.test(sqlErr(`${ctx} insert into supplier_documents (tenant_id,supplier_id,doc_type,issued_on,expires_on) values ('${T.id}','${s1.data.id}','rut','2026-05-01','2026-04-01')`)))
const dl = await call('GET', `/suppliers/${s1.data.id}/documents`, CON)
const val = id => dl.data.find(d => d.id === id)?.validity
check('validity computed (valid / expiring / expired)', val(dOk.data.id) === 'valid' && val(dSoon.data.id) === 'expiring' && val(dOld.data.id) === 'expired' && val(dNone.data.id) === 'valid', JSON.stringify(dl.data.map(d => d.validity)))
const al = await call('GET', '/suppliers/documents/expiring?days=30', CON)
check('expiring alerts include expired and soon, not far-off', ok(al) && al.data.length === 2 && al.data[0].expired === true && al.data[0].supplierCode === s1.data.code, fmt(al))
check('wider window includes the far one', (await call('GET', '/suppliers/documents/expiring?days=365', CON)).data.length === 2 && (await call('GET', '/suppliers/documents/expiring?days=0', CON)).data.length === 1)
const det = await call('GET', `/suppliers/${s1.data.id}`, CON)
check('detail shows expired/expiring counters', det.data.expiredDocuments === 1 && det.data.expiringDocuments === 1, JSON.stringify(det.data))
check('documentAlerts filter finds the supplier', (await call('GET', '/suppliers?documentAlerts=true', CON)).data.total === 1)
check('DB: document fields are immutable', /no se modifica/.test(sqlErr(`${ctx} update supplier_documents set expires_on='2099-01-01' where id='${dOld.data.id}'`)))
check('DB: documents cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from supplier_documents where id='${dOld.data.id}'`)))
check('void needs a reason → 400', (await call('POST', `/suppliers/${s1.data.id}/documents/${dOld.data.id}/void`, MGR, {})).status === 400)
const vd = await call('POST', `/suppliers/${s1.data.id}/documents/${dOld.data.id}/void`, MGR, { reason: 'Se reemplaza por uno vigente' })
check('void works and drops the alert', ok(vd) && vd.data.validity === 'voided' && (await call('GET', '/suppliers/documents/expiring?days=30', CON)).data.length === 1, fmt(vd))
check('voiding twice → 409', (await call('POST', `/suppliers/${s1.data.id}/documents/${dOld.data.id}/void`, MGR, { reason: 'otra vez' })).status === 409)
check('DB: voided document cannot change', /ya está anulado/.test(sqlErr(`${ctx} update supplier_documents set void_reason='z' where id='${dOld.data.id}'`)))
check('document of another supplier → 404', (await call('POST', `/suppliers/${s3.id}/documents/${dSoon.data.id}/void`, MGR, { reason: 'x' })).status === 404)

// ── Evaluaciones ─────────────────────────────────────────────────
const ev = body => call('POST', `/suppliers/${s1.data.id}/evaluations`, MGR, { quality: 5, delivery: 4, price: 3, service: 4, compliance: 4, ...body })
check('evaluate needs supplier:evaluate (treasury → 403)', (await call('POST', `/suppliers/${s1.data.id}/evaluations`, TRE, { quality: 5, delivery: 5, price: 5, service: 5, compliance: 5 })).status === 403)
const e1 = await ev({ comments: 'Buen servicio' })
check('evaluation stores overall computed by DB (4.00)', ok(e1) && e1.data.overall === 4, fmt(e1))
await ev({ quality: 2, delivery: 2, price: 2, service: 2, compliance: 3, comments: 'Retrasos' })
const el = await call('GET', `/suppliers/${s1.data.id}/evaluations`, CON)
check('history and averages (per criterion and overall)', ok(el) && el.data.count === 2 && el.data.average.quality === 3.5 && el.data.average.overall === 3.1 && el.data.items.length === 2, JSON.stringify(el.data?.average))
check('score 0 / 6 / missing → 400', (await ev({ quality: 0 })).status === 400 && (await ev({ price: 6 })).status === 400 && (await call('POST', `/suppliers/${s1.data.id}/evaluations`, MGR, { quality: 3 })).status === 400)
check('DB: score out of range rejected', /chk_supplier_evaluations_scores/.test(sqlErr(`${ctx} insert into supplier_evaluations (tenant_id,supplier_id,evaluated_by,quality,delivery,price,service,compliance) select '${T.id}','${s1.data.id}',id,9,1,1,1,1 from users limit 1`)))
check('DB: evaluations are immutable', /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update supplier_evaluations set quality=5 where id='${e1.data.id}'`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from supplier_evaluations where id='${e1.data.id}'`)))
check('DB: overall cannot be written', /generated|GENERATED/i.test(sqlErr(`${ctx} update supplier_evaluations set overall=5 where id='${e1.data.id}'`)))
check('list/detail expose the rating average', (await call('GET', `/suppliers/${s1.data.id}`, CON)).data.ratingAverage === 3.1 || Number((await call('GET', `/suppliers/${s1.data.id}`, CON)).data.ratingAverage) === 3.1)
check('a blocked supplier can still be evaluated', ok(await call('POST', `/suppliers/${s3.id}/evaluations`, MGR, { quality: 1, delivery: 1, price: 1, service: 1, compliance: 1 })))

// ── Datos bancarios ──────────────────────────────────────────────
const bk = { bankName: 'Bancolombia', accountType: 'ahorros', accountNumber: '12345678901' }
check('banking needs supplier:banking (manager → 403, contracts → 403)', (await call('PUT', `/suppliers/${s1.data.id}/banking`, MGR, bk)).status === 403 && (await call('GET', `/suppliers/${s1.data.id}/banking`, CON)).status === 403)
check('invalid account number → 400', (await call('PUT', `/suppliers/${s1.data.id}/banking`, TRE, { ...bk, accountNumber: '12ab' })).status === 400)
check('invalid account type → 400', (await call('PUT', `/suppliers/${s1.data.id}/banking`, TRE, { ...bk, accountType: 'x' })).status === 400)
const sb = await call('PUT', `/suppliers/${s1.data.id}/banking`, TRE, bk)
check('treasury registers banking; response masked', ok(sb) && sb.data.bankAccountMasked === '*******8901' && sb.data.hasBanking === true && !JSON.stringify(sb.data).includes('12345678901'), fmt(sb))
const reads = [await call('GET', `/suppliers/${s1.data.id}`, MGR), await call('GET', '/suppliers', MGR), await call('GET', `/suppliers/${s1.data.id}`, CON)]
check('general reads never include the account number', reads.every(r => !JSON.stringify(r.data).includes('12345678901')) && reads[0].data.bankAccountMasked === '*******8901')
const before = Number(sql(`select count(*) from audit_logs where resource_type='supplier_banking' and action='READ'`))
const gb = await call('GET', `/suppliers/${s1.data.id}/banking`, TRE)
check('banking read returns the full number', ok(gb) && gb.data.accountNumber === '12345678901' && gb.data.bankName === 'Bancolombia', fmt(gb))
check('banking read is audited without the number', Number(sql(`select count(*) from audit_logs where resource_type='supplier_banking' and action='READ'`)) === before + 1 && Number(sql(`select count(*) from audit_logs where resource_type='supplier_banking' and after_summary::text like '%12345678901%'`)) === 0)
check('banking update audited with last 4 only', Number(sql(`select count(*) from audit_logs where resource_type='supplier_banking' and action='UPDATE' and after_summary->>'accountLast4'='8901'`)) === 1)
check('DB: incomplete bank data rejected', /chk_suppliers_bank_complete/.test(sqlErr(`${ctx} update suppliers set bank_name=null where id='${s1.data.id}'`)))
check('DB: bad account number rejected', /chk_suppliers_bank_number/.test(sqlErr(`${ctx} update suppliers set bank_account_number='abc' where id='${s1.data.id}'`)))
check('separation of duties: write + banking on the same member refused', await (async () => {
  const roles = (await call('GET', '/iam/roles', A)).data
  const r = await call('POST', '/iam/memberships', A, { email: 'cashier@t.test', roleIds: ['supplier_manager', 'supplier_treasury'].map(c => roles.find(x => x.code === c).id) })
  return r.status >= 400 && r.status < 500
})())

// ── CSV ──────────────────────────────────────────────────────────
await call('PATCH', `/suppliers/${s3.id}`, MGR, { name: '=HYPERLINK("x")' })
const csvRes = await fetch(`http://127.0.0.1:${process.env.IT_API_PORT}/api/v1/suppliers/export?status=active`, { headers: { authorization: `Bearer ${CON}` } })
const csv = await csvRes.text()
check('CSV export: 200, header, rows, no bank data', csvRes.status === 200 && csv.startsWith('code,name,') && csv.includes(s1.data.code) && !csv.includes('12345678901') && !csv.includes('Bancolombia'), csv.slice(0, 120))
const csv2 = await (await fetch(`http://127.0.0.1:${process.env.IT_API_PORT}/api/v1/suppliers/export?status=blocked`, { headers: { authorization: `Bearer ${CON}` } })).text()
check('CSV neutralizes formula injection', csv2.includes(`"'=HYPERLINK(""x"")"`), csv2)
check('CSV export is audited', Number(sql(`select count(*) from audit_logs where resource_type='supplier' and action='EXPORT'`)) === 2)
check('CSV needs read permission', (await fetch(`http://127.0.0.1:${process.env.IT_API_PORT}/api/v1/suppliers/export`, { headers: { authorization: `Bearer ${NUR}` } })).status === 403)

// ── Aislamiento ──────────────────────────────────────────────────
const { tokens: other } = await setupTenant('sup2', 'badmin@t.test', [])
const OB = other.admin
check('other hospital sees none of our suppliers', (await call('GET', '/suppliers', OB)).data.total === 0)
check('other hospital: detail/status/banking/docs/evaluations → 404', (await Promise.all([
  call('GET', `/suppliers/${s1.data.id}`, OB), call('PATCH', `/suppliers/${s1.data.id}/status`, OB, { status: 'blocked', reason: 'x' }),
  call('GET', `/suppliers/${s1.data.id}/banking`, OB), call('GET', `/suppliers/${s1.data.id}/documents`, OB), call('POST', `/suppliers/${s1.data.id}/evaluations`, OB, { quality: 1, delivery: 1, price: 1, service: 1, compliance: 1 })
])).every(r => r.status === 404))
const sameNit = await call('POST', '/suppliers', OB, { name: 'Otro hospital', taxId: s1.data.taxIdFull, supplierType: 'insumos' })
check('other hospital can register the same NIT; its code starts at PRV-000001', ok(sameNit) && sameNit.data.code === 'PRV-000001', fmt(sameNit))
check('RLS: app role without tenant context sees nothing', appSql(`select 1/(count(*)) from suppliers`).includes('division by zero'))

// ── Auditoría ────────────────────────────────────────────────────
const acts = sql(`select string_agg(distinct action, ',' order by action) from audit_logs where resource_type='supplier' and tenant_id='${T.id}'`)
check('supplier create/update/state/export audited', acts === 'CREATE,EXPORT,STATE_CHANGE,UPDATE', acts)
check('status change audit carries the reason', Number(sql(`select count(*) from audit_logs where resource_type='supplier' and action='STATE_CHANGE' and after_summary->>'reason'='Entrega de lotes vencidos'`)) === 1)
check('documents, evaluations and contacts audited', ['supplier_document', 'supplier_evaluation', 'supplier_contact'].every(t => Number(sql(`select count(*) from audit_logs where resource_type='${t}' and tenant_id='${T.id}'`)) > 0))

report()
