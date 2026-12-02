// Fase 3 · 7.5–7.6: costo por lote (promedio ponderado en el libro mayor) y devoluciones de pacientes al mismo lote.
import { call, check, fmt, ok, report, seedLotSql, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('cr', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['pharmacist']]])
const D = tokens['doc@t.test'], PH = tokens['local@t.test'], A = tokens.admin
const day = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
let seq = 0
const patient = async () => (await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(7000 + ++seq), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const encounter = async () => (await call('POST', '/clinical/encounters', D, { patientId: await patient(), providerId: uid('doc@t.test') })).data.id
const med = async code => (await call('POST', '/pharmacy/medications', PH, { code, name: `Med ${code}`, activeIngredient: `Principio ${code}`, concentration: '10 mg', unitOfMeasure: 'tableta' })).data.id
const line = (medicationId, quantity) => ({ medicationId, doseAmount: 1, doseUnit: 'tableta', route: 'oral', frequencyHours: 8, durationDays: 1, quantity })
const prescribe = async lines => (await call('POST', '/pharmacy/prescriptions', D, { encounterId: await encounter(), lines })).data?.id
const receive = (medicationId, lotNumber, expiresOn, quantity, unitCost) => call('POST', '/pharmacy/inventory/lots', PH, { medicationId, lotNumber, expiresOn, quantity, unitCost })
const row = id => sql(`select quantity_on_hand || '|' || coalesce(unit_cost::text,'null') from inventory_items where id='${id}'`)
const giveBack = (id, lines, reason = 'Paciente suspendió el tratamiento') => call('POST', `/pharmacy/prescriptions/${id}/returns`, PH, { lines, reason })

// ── Costo en la entrada y promedio ponderado ─────────────────────
const M = await med('CST')
check('lot intake without unitCost → 400', (await receive(M, 'L1', day(200), 10)).status === 400)
check('negative unitCost → 400', (await receive(M, 'L1', day(200), 10, -1)).status === 400)
const r1 = await receive(M, 'L1', day(200), 10, 100)
const L1 = r1.data?.id
check('intake with cost: lot valued at that cost', ok(r1) && r1.data.unitCost === 100 && row(L1) === '10|100.0000', fmt(r1))
await receive(M, 'L1', day(200), 30, 200)
check('second intake: weighted average (10×100 + 30×200)/40 = 175', row(L1) === '40|175.0000', row(L1))
const mv = await call('POST', '/pharmacy/inventory/movements', PH, { inventoryItemId: L1, movementType: 'receipt', quantity: 10, reason: 'Sin factura' })
check('receipt without cost enters at current cost (average unchanged)', ok(mv) && row(L1) === '50|175.0000', row(L1))
check('direct cost UPDATE is blocked by the DB', /change only through stock movements/.test(sqlErr(`select set_config('app.tenant_id','${T.id}',false); update inventory_items set unit_cost = 1 where id='${L1}'`)))
check('a lot cannot be created already costed', /starts at 0 and without cost/.test(sqlErr(`select set_config('app.tenant_id','${T.id}',false); insert into inventory_items (tenant_id, facility_id, medication_id, lot_number, expires_on, quantity_on_hand, unit_cost) values ('${T.id}','${F1}','${M}','X','${day(50)}',0,5)`)))

// ── Dispensación valorizada ──────────────────────────────────────
const P1 = await prescribe([line(M, 8)])
const d1 = await call('POST', `/pharmacy/prescriptions/${P1}/dispense`, PH)
check('dispense reports unit cost and total cost', ok(d1) && d1.data.allocations[0].unitCost === 175 && d1.data.totalCost === 1400, fmt(d1))
check('dispense movement stored at lot cost', sql(`select unit_cost from stock_movements where reference_id='${P1}' and movement_type='dispense'`) === '175.0000')
check('outflow does not change the average', row(L1) === '42|175.0000', row(L1))

// ── Devoluciones ─────────────────────────────────────────────────
const P0 = await prescribe([line(M, 1)])
check('return on a non-dispensed prescription → 409', (await giveBack(P0, [{ medicationId: M, quantity: 1 }])).status === 409)
const other = await med('OTRO')
check('return of a medication not in the prescription → 400', (await giveBack(P1, [{ medicationId: other, quantity: 1 }])).status === 400)
check('short reason → 400', (await giveBack(P1, [{ medicationId: M, quantity: 1 }], 'corto')).status === 400)
check('returning more than dispensed → 409, nothing moved', (await giveBack(P1, [{ medicationId: M, quantity: 9 }])).status === 409 && row(L1) === '42|175.0000')
await receive(M, 'L1', day(200), 8, 300) // cambia el promedio antes de la devolución
const avgBefore = row(L1)
const g1 = await giveBack(P1, [{ medicationId: M, quantity: 3 }])
check('partial return accepted, back into the same lot', ok(g1) && g1.data.returned[0].inventoryItemId === L1 && g1.data.returned[0].quantity === 3, fmt(g1))
check('return enters at the current lot cost (average unchanged)', row(L1).split('|')[1] === avgBefore.split('|')[1] && row(L1).split('|')[0] === '53', `${avgBefore} → ${row(L1)}`)
check('return movement typed reversal with reason code and reference', sql(`select count(*) from stock_movements where reference_id='${P1}' and movement_type='reversal' and reason_code='devolucion_paciente'`) === '1')
check('cumulative cap: 6 more (3+6 > 8) → 409', (await giveBack(P1, [{ medicationId: M, quantity: 6 }])).status === 409)
check('remaining 5 can be returned', ok(await giveBack(P1, [{ medicationId: M, quantity: 5 }])))
check('nothing left to return → 409', (await giveBack(P1, [{ medicationId: M, quantity: 1 }])).status === 409)
check('DB rejects a reversal beyond the dispensed amount even bypassing the API', /Cannot return/.test(sqlErr(`select set_config('app.tenant_id','${T.id}',false); insert into stock_movements (tenant_id, facility_id, inventory_item_id, movement_type, quantity, balance_after, performed_by, reason, reference_id) values ('${T.id}','${F1}','${L1}','reversal',1,0,'${uid('local@t.test')}','x','${P1}')`)))
check('DB rejects a reversal without reference', /must reference/.test(sqlErr(`select set_config('app.tenant_id','${T.id}',false); insert into stock_movements (tenant_id, facility_id, inventory_item_id, movement_type, quantity, balance_after, performed_by, reason) values ('${T.id}','${F1}','${L1}','reversal',1,0,'${uid('local@t.test')}','x')`)))

// Concurrencia: dos devoluciones simultáneas no pueden sumar más de lo dispensado.
const P2 = await prescribe([line(M, 4)])
await call('POST', `/pharmacy/prescriptions/${P2}/dispense`, PH)
const races = await Promise.all([1, 2, 3].map(() => giveBack(P2, [{ medicationId: M, quantity: 2 }])))
check('3 simultaneous returns of 2 over 4 dispensed: exactly 2 succeed', races.filter(ok).length === 2 && races.filter(r => r.status === 409).length === 1, races.map(r => r.status).join(','))

// Lote vencido: no recibe devoluciones.
const E = await med('VENC')
const LE = seedLotSql(T.id, F1, E, 'LE', day(30), 5, 'local@t.test')
const P3 = await prescribe([line(E, 2)])
await call('POST', `/pharmacy/prescriptions/${P3}/dispense`, PH)
sql(`select set_config('app.tenant_id','${T.id}',false); alter table inventory_items disable trigger user; update inventory_items set expires_on='${day(-2)}' where id='${LE}'; alter table inventory_items enable trigger user`)
check('return into an expired lot → 409', (await giveBack(P3, [{ medicationId: E, quantity: 1 }])).status === 409)

// ── Valorización, kardex y conciliación ──────────────────────────
const val = await call('GET', '/pharmacy/inventory/valuation', PH)
const vm = val.data?.items?.find(i => i.medicationId === M)
const expectedValue = Number(sql(`select round(quantity_on_hand * unit_cost, 2) from inventory_items where id='${L1}'`))
check('valuation = quantity × average cost', ok(val) && vm && vm.quantity === Number(row(L1).split('|')[0]) && vm.value === expectedValue, fmt(val))
check('uncosted stock is reported separately', val.data?.items?.find(i => i.medicationId === E)?.uncostedQuantity === 3, JSON.stringify(val.data?.items))
check('expired stock is flagged in valuation', val.data?.items?.find(i => i.medicationId === E)?.expiredQuantity === 3)
const k = await call('GET', `/pharmacy/inventory/lots/${L1}/kardex`, PH)
check('kardex lists every movement with cost and running balance', ok(k) && k.data.movements.length === Number(sql(`select count(*) from stock_movements where inventory_item_id='${L1}'`)) && k.data.movements.at(-1).balanceAfter === k.data.lot.quantityOnHand, fmt(k))
check('kardex of another lot id → 404', (await call('GET', `/pharmacy/inventory/lots/00000000-0000-4000-8000-000000000000/kardex`, PH)).status === 404)
const rec = await call('GET', '/pharmacy/inventory/reconciliation', PH)
check('ledger still reconciles after costs and returns', ok(rec) && rec.data.consistent === true, fmt(rec))
check('physician cannot register returns (no dispensing:write) → 403', (await call('POST', `/pharmacy/prescriptions/${P2}/returns`, D, { lines: [{ medicationId: M, quantity: 1 }], reason: 'Paciente suspendió el tratamiento' })).status === 403)

report()
