// Fase 3 · 7.1–7.2: dispensación FEFO real (nunca lotes vencidos, reparto entre lotes, sin deadlocks ni sobregiros).
import { call, check, fmt, ok, receiveLot, report, seedLotSql, setupTenant, sql, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('ff', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['pharmacist']]])
const D = tokens['doc@t.test'], PH = tokens['local@t.test'], A = tokens.admin
const day = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
let seq = 0
const patient = async () => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(5000 + ++seq), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const encounter = async () => (await call('POST', '/clinical/encounters', D, { patientId: await patient(), providerId: uid('doc@t.test') })).data.id
const med = async code => (await call('POST', '/pharmacy/medications', PH, { code, name: `Med ${code}`, activeIngredient: `Principio ${code}`, concentration: '10 mg', unitOfMeasure: 'tableta' })).data.id
const lot = async (medicationId, lotNumber, expiresOn, quantity) =>
  expiresOn < day(0) ? seedLotSql(T.id, F1, medicationId, lotNumber, expiresOn, quantity, 'local@t.test') : receiveLot(PH, medicationId, lotNumber, expiresOn, quantity)
const line = (medicationId, quantity) => ({ medicationId, doseAmount: 1, doseUnit: 'tableta', route: 'oral', frequencyHours: 8, durationDays: 1, quantity })
const prescribe = async lines => (await call('POST', '/pharmacy/prescriptions', D, { encounterId: await encounter(), lines })).data?.id
const qty = id => Number(sql(`select quantity_on_hand from inventory_items where id='${id}'`))
const dispense = id => call('POST', `/pharmacy/prescriptions/${id}/dispense`, PH)

// ── FEFO y vencidos ──────────────────────────────────────────────
const A1 = await med('A')
const expired = await lot(A1, 'VENCIDO', day(-1), 10)
const soon = await lot(A1, 'PRONTO', day(30), 3)
const later = await lot(A1, 'LUEGO', day(90), 10)
const r1 = await dispense(await prescribe([line(A1, 5)]))
check('dispense succeeds', ok(r1), fmt(r1))
check('expired lot is never touched', qty(expired) === 10, String(qty(expired)))
check('FEFO: the lot expiring first is used first, the rest from the next lot', qty(soon) === 0 && qty(later) === 8, `${qty(soon)} / ${qty(later)}`)
check('response reports the allocation per lot', JSON.stringify(r1.data?.allocations?.map(a => [a.lotNumber, a.quantity])) === '[["PRONTO",3],["LUEGO",2]]', JSON.stringify(r1.data))
check('one stock movement per lot', sql(`select count(*) from stock_movements where movement_type='dispense' and inventory_item_id in ('${soon}','${later}')`) === '2')
const r2 = await dispense(await prescribe([line(A1, 12)]))
check('not enough NON-expired stock (8 valid + 10 expired) → 409, nothing moved', r2.status === 409 && /non-expired/.test(r2.message) && qty(later) === 8 && qty(expired) === 10, fmt(r2))

// ── Sin deadlocks: líneas en orden cruzado ───────────────────────
const B1 = await med('B'), C1 = await med('C')
await lot(B1, 'B1', day(60), 100)
await lot(C1, 'C1', day(60), 100)
const statuses = []
for (let i = 0; i < 5; i++) {
  const [p1, p2] = [await prescribe([line(B1, 1), line(C1, 1)]), await prescribe([line(C1, 1), line(B1, 1)])]
  const rs = await Promise.all([dispense(p1), dispense(p2)])
  statuses.push(...rs.map(r => r.status))
}
check('10 simultaneous dispenses with crossed line order: no deadlock / 500', statuses.every(s => s === 200 || s === 201), statuses.join(','))
check('stock decreased exactly once per dispensed unit', sql(`select sum(quantity_on_hand) from inventory_items where medication_id in ('${B1}','${C1}')`) === '180')

// ── Sin sobregiro: dos fórmulas compiten por el último stock ─────
const C2 = await med('D')
const only = await lot(C2, 'D1', day(60), 10)
const race = await Promise.all([dispense(await prescribe([line(C2, 6)])), dispense(await prescribe([line(C2, 6)]))])
check('two prescriptions of 6 with stock 10 → exactly one dispensed', race.filter(ok).length === 1 && race.filter(r => r.status === 409).length === 1, race.map(fmt).join(' | '))
check('stock never negative and ledger consistent', qty(only) === 4 && sql(`select sum(quantity) from stock_movements where inventory_item_id='${only}'`) === '4')
report()
