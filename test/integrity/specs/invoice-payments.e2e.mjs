// Fase 3 · 8.1, 8.2, 8.4: carreras de factura (editar vs emitir, anular vs pagar) y pagos en línea en dos fases.
import { randomUUID } from 'node:crypto'
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const { tokens } = await setupTenant('fp', 'admin@t.test', [['billing@t.test', ['billing_clerk']]])
const BL = tokens['billing@t.test']
const reg = await call('POST', '/portal/auth/register', null, {
  hospitalSlug: 'fp', email: 'pac@t.test', password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true,
  patient: { identificationType: 'cedula', identification: '4242', firstname: 'A', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' }
})
const pid = reg.data?.patientId
const PT = (await call('POST', '/auth/sign-in', null, { email: 'pac@t.test', password: 'Paciente#2026' })).data?.access_token
check('setup: billing clerk and portal patient', !!pid && !!PT, fmt(reg))

const draft = async (price = 100000) =>
  (await call('POST', '/billing/invoices', BL, { patientId: pid, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: price }] })).data?.id
const issued = async (price = 100000) => {
  const id = await draft(price)
  await call('POST', `/billing/invoices/${id}/issue`, BL)
  return id
}
const inv = id => sql(`select status||'|'||total||'|'||amount_paid||'|'||balance from invoices where id='${id}'`)
const consistent = id => sql(`select (i.total = coalesce((select sum(l.total) from invoice_lines l where l.invoice_id=i.id),0)) and (i.status in ('draft','void') or i.balance = i.total - i.amount_paid - i.credited_total) from invoices i where i.id='${id}'`) === 't'

// ── 8.1 editar vs emitir ─────────────────────────────────────────
const s1 = []
let broken = 0
for (let i = 0; i < 6; i++) {
  const id = await draft()
  const rs = await Promise.all([
    call('PATCH', `/billing/invoices/${id}`, BL, { lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: 5 }] }),
    call('POST', `/billing/invoices/${id}/issue`, BL)
  ])
  s1.push(...rs.map(r => r.status))
  if (!consistent(id)) broken++
}
check('edit vs issue at the same time: no 500', s1.every(s => s < 500), s1.join(','))
check('invoice totals always match their lines and balance = total − paid', broken === 0, `${broken} inconsistent`)
const I0 = await issued()
check('editing an issued invoice → 409', (await call('PATCH', `/billing/invoices/${I0}`, BL, { notes: 'x' })).status === 409)
check('DB: lines of an issued invoice are frozen', /only change while the invoice is a draft/.test(sqlErr(`update invoice_lines set unit_price=1 where invoice_id='${I0}'`)))
check('DB: amounts of an issued invoice are frozen', /cannot be modified/.test(sqlErr(`update invoices set total=1, balance=1 where id='${I0}'`)))
check('DB: invoices cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from invoices where id='${I0}'`)))

// ── 8.2 anular vs pagar ──────────────────────────────────────────
let lost = 0
const s2 = []
for (let i = 0; i < 6; i++) {
  const id = await issued()
  const rs = await Promise.all([
    call('POST', `/billing/invoices/${id}/credit-notes`, BL, { reason: 'Error en la facturación del servicio' }),
    call('POST', `/billing/invoices/${id}/payments`, BL, { method: 'cash', amount: 40000 })
  ])
  s2.push(...rs.map(r => r.status))
  if (!consistent(id) || sql(`select (amount_paid + credited_total <= total)::text from invoices where id='${id}'`) !== 'true') lost++
}
check('full credit note vs payment at the same time: they serialize, no 500', s2.every(s => s < 500), s2.join(','))
check('paid + credited never exceeds the total and balance stays consistent', lost === 0, `${lost}`)

// ── 8.4 pagos en línea en dos fases ──────────────────────────────
const P1 = await issued(100000)
const key = randomUUID()
const pay = (invoiceId, token, k, amount) =>
  call('POST', `/portal/billing/invoices/${invoiceId}/payments`, PT, { method: 'card', paymentToken: token, ...(amount ? { amount } : {}) }, ...[])
const payK = (invoiceId, token, k, amount) =>
  fetch(`http://127.0.0.1:${process.env.IT_API_PORT ?? 4999}/api/v1/portal/billing/invoices/${invoiceId}/payments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${PT}`, 'idempotency-key': k },
    body: JSON.stringify({ method: 'card', paymentToken: token, ...(amount ? { amount } : {}) })
  }).then(async r => ({ status: r.status, data: (await r.json()).data }))
const a1 = await payK(P1, 'tok_ok', key, 30000)
check('portal payment approved', ok(a1) && a1.data?.status === 'approved', JSON.stringify(a1))
const a2 = await payK(P1, 'tok_ok', key, 30000)
check('retry with the same Idempotency-Key returns the same payment (no double charge)', a2.data?.id === a1.data?.id && sql(`select count(*) from payments where invoice_id='${P1}' and status='approved'`) === '1', JSON.stringify(a2))
const dec = await payK(P1, 'tok_declined', randomUUID(), 10000)
check('declined payment recorded as rejected, balance untouched', dec.data?.status === 'rejected' && inv(P1) === 'partially_paid|100000.00|30000.00|70000.00', `${JSON.stringify(dec)} ${inv(P1)}`)

const P2 = await issued(50000)
const t1 = await payK(P2, 'tok_timeout', randomUUID())
check('gateway charged but did not answer → payment stays pending, invoice untouched', t1.data?.status === 'pending' && inv(P2) === 'issued|50000.00|0.00|50000.00', `${JSON.stringify(t1)} ${inv(P2)}`)
check('credit notes are blocked while an online payment is in progress', (await call('POST', `/billing/invoices/${P2}/credit-notes`, BL, { reason: 'Intento de acreditar durante un pago' })).status === 409)
check('front desk cannot take the amount already reserved by the pending payment', (await call('POST', `/billing/invoices/${P2}/payments`, BL, { method: 'cash', amount: 10000 })).status === 400)
const rec = await call('POST', '/billing/invoices/payments/reconcile', BL)
check('reconciliation asks the gateway and applies the charge', ok(rec) && rec.data?.resolved === 1 && inv(P2) === 'paid|50000.00|50000.00|0.00', `${fmt(rec)} ${JSON.stringify(rec.data)} ${inv(P2)}`)
check('the recovered payment has a receipt number', sql(`select (receipt_number is not null)::text from payments where id='${t1.data?.id}'`) === 'true')

const P3 = await issued(90000)
const many = await Promise.all([1, 2, 3].map(() => payK(P3, 'tok_ok', randomUUID())))
check('3 simultaneous full payments → only one charge is reserved and approved', many.filter(r => r.data?.status === 'approved').length === 1 && many.filter(r => r.status === 400 || r.status === 409).length === 2, many.map(r => r.status + ':' + r.data?.status).join(','))
check('invoice paid exactly once', inv(P3) === 'paid|90000.00|90000.00|0.00', inv(P3))
check('DB: an approved payment cannot be modified', /cannot go from approved|cannot change/.test(sqlErr(`update payments set status='rejected' where id='${a1.data?.id}'`)))
void pay
report()
