// Fase 3 · 8.3: las facturas emitidas no se anulan — se ajustan con notas crédito numeradas e inmutables.
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr } from '../lib.mjs'

const { T, tokens } = await setupTenant('cn', 'admin@t.test', [['billing@t.test', ['billing_clerk']]])
const BL = tokens['billing@t.test'], A = tokens.admin
const pid = (await call('POST', '/patients', A, { identificationType: 'cedula', identification: '8181', firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data?.id
const draft = async (price = 100000) => (await call('POST', '/billing/invoices', BL, { patientId: pid, lines: [{ serviceCode: '890201', description: 'Consulta', quantity: 1, unitPrice: price }] })).data?.id
const issued = async (price = 100000) => {
  const id = await draft(price)
  await call('POST', `/billing/invoices/${id}/issue`, BL)
  return id
}
const inv = id => sql(`select status||'|'||total||'|'||amount_paid||'|'||credited_total||'|'||balance from invoices where id='${id}'`)
const credit = (id, body) => call('POST', `/billing/invoices/${id}/credit-notes`, BL, body)
const pay = (id, amount) => call('POST', `/billing/invoices/${id}/payments`, BL, { method: 'cash', amount })

// ── Anulación solo de borradores ─────────────────────────────────
const d = await draft()
check('a draft can still be voided', ok(await call('POST', `/billing/invoices/${d}/void`, BL, { reason: 'Borrador creado por error' })) && inv(d).startsWith('void|'))
const I1 = await issued()
const v = await call('POST', `/billing/invoices/${I1}/void`, BL, { reason: 'Intento de anular una factura emitida' })
check('an issued invoice cannot be voided → 409 pointing to credit notes', v.status === 409 && /credit note/.test(v.message ?? ''), fmt(v))

// ── Nota crédito total ───────────────────────────────────────────
const n1 = await credit(I1, { reason: 'Servicio facturado dos veces por error' })
const year = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', year: 'numeric' }).format(new Date())
check('full credit note issued with its own consecutive number', ok(n1) && n1.data?.number === `NC-${year}-000001` && n1.data?.amount === 100000, fmt(n1))
check('fully credited unpaid invoice → status credited, balance 0', inv(I1) === 'credited|100000.00|0.00|100000.00|0.00', inv(I1))
check('a credited invoice cannot receive payments', (await pay(I1, 1000)).status === 409)
check('nor more credit notes', (await credit(I1, { reason: 'Segundo intento de acreditar' })).status === 409)
check('credit notes listed for the invoice', ((await call('GET', `/billing/invoices/${I1}/credit-notes`, BL)).data ?? []).length === 1)

// ── Parcial + pago ───────────────────────────────────────────────
const I2 = await issued()
const n2 = await credit(I2, { amount: 30000, reason: 'Descuento por demora en la atención' })
check('partial credit reduces the balance', ok(n2) && inv(I2) === 'issued|100000.00|0.00|30000.00|70000.00', inv(I2))
check('paying more than the remaining balance → 400', (await pay(I2, 80000)).status === 400)
check('paying the remaining balance closes the invoice as paid', ok(await pay(I2, 70000)) && inv(I2) === 'paid|100000.00|70000.00|30000.00|0.00', inv(I2))

const I3 = await issued()
await pay(I3, 40000)
check('cannot credit more than the UNPAID balance (paid money needs a refund) → 400', (await credit(I3, { amount: 70000, reason: 'Acreditar más de lo pendiente' })).status === 400)
check('crediting the unpaid rest of a partially paid invoice → paid', ok(await credit(I3, { reason: 'Saldo condonado por convenio' })) && inv(I3) === 'paid|100000.00|40000.00|60000.00|0.00', inv(I3))
check('reason is mandatory (min 10) → 400', (await credit(await issued(), { reason: 'corto' })).status === 400)

// ── Concurrencia ─────────────────────────────────────────────────
const I4 = await issued()
const race = await Promise.all([credit(I4, { amount: 60000, reason: 'Nota crédito concurrente A' }), credit(I4, { amount: 60000, reason: 'Nota crédito concurrente B' })])
check('two simultaneous credit notes of 60k on a 100k invoice → exactly one', race.filter(ok).length === 1 && race.filter(r => r.status === 400).length === 1 && inv(I4) === 'issued|100000.00|0.00|60000.00|40000.00', `${race.map(fmt).join(' | ')} ${inv(I4)}`)
check('credit note numbers are consecutive without gaps', sql(`select string_agg(number, ',' order by number) from credit_notes where tenant_id='${T.id}'`) === `NC-${year}-000001,NC-${year}-000002,NC-${year}-000003,NC-${year}-000004`)

// ── Garantías en BD ──────────────────────────────────────────────
check('DB: credit notes are immutable', /append-only/.test(sqlErr(`update credit_notes set amount=1 where invoice_id='${I1}'`)))
check('DB: a credited invoice is sealed', /can no longer change/.test(sqlErr(`update invoices set status='issued' where id='${I1}'`)))
check('DB: credited amount can never decrease', /only increase/.test(sqlErr(`update invoices set credited_total=0, balance=total-amount_paid where id='${I4}'`)))
check('DB: issued invoice cannot jump to void', /Invalid invoice transition/.test(sqlErr(`update invoices set status='void' where id='${I4}'`)))
check('credit note + invoice change audited together', Number(sql(`select count(*) from audit_logs where resource_type='credit_note'`)) === 4)
report()
