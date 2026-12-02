// Compras: solicitud → orden (totales calculados por la BD, proveedor activo) → aprobación con tope y segundo aprobador →
// recepción parcial/total (nunca más de lo pedido, idempotente, lotes al inventario con costo) → cierre/anulación,
// historial e inmutabilidad, conciliación, indicadores, CSV, separación de funciones, aislamiento y auditoría.
import { execSync } from 'node:child_process'
import { call as call0, check, fmt, ok, report, setupTenant, sql, sqlErr, uid, day } from '../lib.mjs'

const call = async (...args) => { try { return await call0(...args) } catch { return await call0(...args) } }
const { T, F1, tokens } = await setupTenant('pur', 'admin@t.test', [
  ['doc@t.test', ['purchasing_buyer']], ['dir@t.test', ['purchasing_approver']], ['shared@t.test', ['purchasing_approver']],
  ['local@t.test', ['warehouse_receiver']], ['billing@t.test', ['medical_director']]
])
const A = tokens.admin, BUY = tokens['doc@t.test'], AP1 = tokens['dir@t.test'], AP2 = tokens['shared@t.test'], WH = tokens['local@t.test'], DIR = tokens['billing@t.test']
const T2 = await setupTenant('pur2', 'badmin@t.test', [])
const B2 = T2.tokens.admin
const ctx = `select set_config('app.tenant_id','${T.id}',false);`
const ADMIN = uid('admin@t.test'), BUYER = uid('doc@t.test')

const W = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
const dv = nit => { const s = [...nit].reverse().reduce((a, d, i) => a + Number(d) * W[i], 0) % 11; return String(s > 1 ? 11 - s : s) }
let n = 0
const supplier = async (token = A) => { const id = String(900200000 + ++n * 7); return (await call('POST', '/suppliers', token, { name: `Proveedor ${id}`, taxId: `${id}-${dv(id)}`, supplierType: 'medicamentos', paymentTermsDays: 30 })).data }
const med = async code => (await call('POST', '/pharmacy/medications', A, { code, name: `Med ${code}`, activeIngredient: `P ${code}`, concentration: '10 mg', unitOfMeasure: 'tableta' })).data.id
const roles = (await call('GET', '/iam/roles', A)).data
const S1 = await supplier()
const M1 = await med('PUR-1'), M2 = await med('PUR-2')
check('fixtures: supplier and medications created', !!S1?.id && !!M1 && !!M2, JSON.stringify(S1))

// ── Configuración: sin valores sembrados ─────────────────────────
const reqBody = { justification: 'Reposición mensual de farmacia', lines: [{ medicationId: M1, quantity: 100 }, { description: 'Guantes de nitrilo talla M', unit: 'caja', quantity: 3 }] }
const rq = await call('POST', '/purchasing/requests', BUY, reqBody)
check('buyer creates a request (SC- numbering, 2 lines)', ok(rq) && /^SC-\d{6}$/.test(rq.data.number) && rq.data.lines.length === 2 && rq.data.status === 'pending', fmt(rq))
const RQ = rq.data
const preCfg = await call('POST', '/purchasing/orders', BUY, { supplierId: S1.id, lines: [{ medicationId: M1, quantity: 1, unitPrice: 10 }] })
check('order before configuring the threshold → 422 (nothing seeded)', preCfg.status === 422, fmt(preCfg))
check('settings not configured', (await call('GET', '/purchasing/settings', BUY)).data?.configured === false)
check('buyer cannot configure the threshold → 403', (await call('PUT', '/purchasing/settings', BUY, { secondApprovalThreshold: 1000000 })).status === 403)
check('approver configures the threshold', ok(await call('PUT', '/purchasing/settings', AP1, { secondApprovalThreshold: 1000000 })))
check('negative threshold → 400', (await call('PUT', '/purchasing/settings', AP1, { secondApprovalThreshold: -1 })).status === 400)
const iva = await call('POST', '/purchasing/tax-rates', AP1, { code: 'iva19', name: 'IVA 19%', rate: 19 })
check('tax rate created (code upper-cased)', ok(iva) && iva.data.code === 'IVA19' && iva.data.rate === 19, fmt(iva))
check('duplicate tax code → 409', (await call('POST', '/purchasing/tax-rates', AP1, { code: 'IVA19', name: 'Otro IVA', rate: 5 })).status === 409)
check('tax rate over 100 → 400', (await call('POST', '/purchasing/tax-rates', AP1, { code: 'X', name: 'xx', rate: 101 })).status === 400)
check('buyer cannot create tax rates → 403', (await call('POST', '/purchasing/tax-rates', BUY, { code: 'Z', name: 'zz', rate: 1 })).status === 403)
check('DB: tax rate and code are immutable', /no se modifican/.test(sqlErr(`${ctx} update purchase_tax_rates set rate=1 where id='${iva.data.id}'`)))

// ── Solicitudes ──────────────────────────────────────────────────
check('request line with medication AND description → 400', (await call('POST', '/purchasing/requests', BUY, { justification: 'Prueba de línea doble', lines: [{ medicationId: M1, description: 'x y', quantity: 1 }] })).status === 400)
check('request with unknown medication → 404', (await call('POST', '/purchasing/requests', BUY, { justification: 'Prueba medicamento', lines: [{ medicationId: '00000000-0000-4000-8000-000000000000', quantity: 1 }] })).status === 404)
check('request with zero lines → 400', (await call('POST', '/purchasing/requests', BUY, { justification: 'Sin líneas aquí', lines: [] })).status === 400)
check('medical director (read only) cannot create requests → 403', (await call('POST', '/purchasing/requests', DIR, reqBody)).status === 403)
check('medical director can list requests', (await call('GET', '/purchasing/requests', DIR)).status === 200)
check('no token → 401', (await call('GET', '/purchasing/requests', null)).status === 401)
check('unknown field is rejected (whitelist) → 400', (await call('POST', '/purchasing/requests', BUY, { ...reqBody, status: 'ordered' })).status === 400)
const rq2 = (await call('POST', '/purchasing/requests', BUY, reqBody)).data
check('cancel a request needs a reason', (await call('POST', `/purchasing/requests/${rq2.id}/cancel`, BUY, { reason: 'x' })).status === 400)
check('cancel a pending request', (await call('POST', `/purchasing/requests/${rq2.id}/cancel`, BUY, { reason: 'Ya no se necesita' })).data?.status === 'cancelled')
const cancel2 = await call('POST', `/purchasing/requests/${rq2.id}/cancel`, BUY, { reason: 'Ya no se necesita' })
check('cancel twice → 409', cancel2.status === 409, fmt(cancel2))
check('DB: cancelled request cannot return to pending', /no permitida/.test(sqlErr(`${ctx} update purchase_requests set status='pending' where id='${rq2.id}'`)))

// ── Orden: totales calculados por la BD ──────────────────────────
const [L1, L2] = RQ.lines
const mkOrder = (token, extra = {}) => call('POST', '/purchasing/orders', token, {
  supplierId: S1.id, expectedDate: day(30),
  lines: [{ medicationId: M1, quantity: 100, unitPrice: 1000.5, taxRateId: iva.data.id }, { description: 'Guantes de nitrilo talla M', unit: 'caja', quantity: 3, unitPrice: 2500.1234 }], ...extra
})
const o1 = await call('POST', '/purchasing/orders', BUY, {
  supplierId: S1.id, requestId: RQ.id, expectedDate: day(30), notes: 'Entrega en bodega',
  lines: [{ requestLineId: L1.id, unitPrice: 1000.5, taxRateId: iva.data.id }, { requestLineId: L2.id, unitPrice: 2500.1234 }]
})
check('order from request: OC- number, pending_approval, quantities copied', ok(o1) && /^OC-\d{6}$/.test(o1.data.number) && o1.data.status === 'pending_approval' && o1.data.lines[0].quantity === 100 && o1.data.lines[1].quantity === 3, fmt(o1))
const O1 = o1.data
check('totals computed by the DB (subtotal 107550.37, tax 19009.50, total 126559.87)', O1.subtotal === 107550.37 && O1.taxTotal === 19009.5 && O1.total === 126559.87, `${O1.subtotal} ${O1.taxTotal} ${O1.total}`)
check('unit price keeps 4 decimals', O1.lines[1].unitPrice === 2500.1234 && O1.lines[1].lineSubtotal === 7500.37)
check('required approvals = 1 under the threshold', O1.requiredApprovals === 1)
check('history starts with creation', O1.history.length === 1 && O1.history[0].toStatus === 'pending_approval')
check('request is now ordered', (await call('GET', `/purchasing/requests/${RQ.id}`, BUY)).data.status === 'ordered')
check('a second order from the same request → 409', (await call('POST', '/purchasing/orders', BUY, { supplierId: S1.id, requestId: RQ.id, lines: [{ requestLineId: L1.id, unitPrice: 5 }] })).status === 409)
check('price with 5 decimals → 400', (await mkOrder(BUY, { lines: [{ medicationId: M1, quantity: 1, unitPrice: 1.12345 }] })).status === 400)
check('negative price → 400', (await mkOrder(BUY, { lines: [{ medicationId: M1, quantity: 1, unitPrice: -1 }] })).status === 400)
check('unknown supplier → 404', (await mkOrder(BUY, { supplierId: '00000000-0000-4000-8000-000000000000' })).status === 404)
check('unknown tax rate → 404', (await mkOrder(BUY, { lines: [{ medicationId: M1, quantity: 1, unitPrice: 1, taxRateId: '00000000-0000-4000-8000-000000000000' }] })).status === 404)
check('approver cannot create orders → 403', (await mkOrder(AP1)).status === 403)
check('warehouse cannot create orders → 403', (await mkOrder(WH)).status === 403)
const sInactive = await supplier()
await call('PATCH', `/suppliers/${sInactive.id}/status`, A, { status: 'inactive', reason: 'Fuera de contrato' })
const oInact = await mkOrder(BUY, { supplierId: sInactive.id })
check('only an ACTIVE supplier can receive orders → 409', oInact.status === 409, fmt(oInact))
check('DB: inactive supplier rejected even by direct SQL', /proveedor activo/.test(sqlErr(`${ctx} insert into purchase_orders (tenant_id,facility_id,number,supplier_id,second_approval_threshold,created_by) values ('${T.id}','${F1}','OC-X1','${sInactive.id}',1,'${BUYER}')`)))

// ── Garantías de BD sobre la orden ───────────────────────────────
check('DB: totals cannot be written directly', /deben coincidir/.test(sqlErr(`${ctx} update purchase_orders set subtotal=1, total=1 where id='${O1.id}'`)))
check('DB: a new order cannot bring totals', /calcula la base de datos/.test(sqlErr(`${ctx} insert into purchase_orders (tenant_id,facility_id,number,supplier_id,second_approval_threshold,created_by,subtotal,total) values ('${T.id}','${F1}','OC-X2','${S1.id}',1,'${BUYER}',5,5)`)))
check('DB: lines are immutable (price)', /inmutables/.test(sqlErr(`${ctx} update purchase_order_lines set unit_price=1 where order_id='${O1.id}'`)))
check('DB: lines cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from purchase_order_lines where order_id='${O1.id}'`)))
check('DB: received quantity cannot be bumped by hand', /solo la actualizan las recepciones/.test(sqlErr(`${ctx} update purchase_order_lines set received_quantity=1 where order_id='${O1.id}'`)))
check('DB: orders cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from purchase_orders where id='${O1.id}'`)))
check('DB: supplier cannot change', /no se modifican/.test(sqlErr(`${ctx} update purchase_orders set supplier_id='${S1.id}', notes='x' where id='${O1.id}'`)))
check('DB: pending → received is not a valid transition', /no permitida/.test(sqlErr(`${ctx} update purchase_orders set status='received' where id='${O1.id}'`)))
check('DB: approving without approvals is rejected', /requiere 1 aprobación/.test(sqlErr(`${ctx} update purchase_orders set status='approved' where id='${O1.id}'`)))
check('DB: cancelling needs a reason', /exige un motivo/.test(sqlErr(`${ctx} update purchase_orders set status='cancelled' where id='${O1.id}'`)))
check('DB: the creator cannot approve (direct SQL)', /Separación de funciones/.test(sqlErr(`${ctx} insert into purchase_order_approvals (tenant_id,order_id,approver_id,decision) values ('${T.id}','${O1.id}','${BUYER}','approve')`)))
check('DB: history and approvals are immutable', /append-only/.test(sqlErr(`${ctx} update purchase_order_history set reason='x' where order_id='${O1.id}'`)))
check('DB: app role cannot update/delete receipts or history', sql(`select has_table_privilege('hospital_app','purchase_receipts','UPDATE') or has_table_privilege('hospital_app','purchase_order_history','DELETE') or has_table_privilege('hospital_app','purchase_orders','DELETE')`) === 'f')
check('DB: receiving needs an approved order', /Solo se recibe mercancía/.test(sqlErr(`${ctx} insert into purchase_receipts (tenant_id,facility_id,order_id,number,idempotency_key,request_hash,received_by) values ('${T.id}','${F1}','${O1.id}','RC-X','key-12345678','h','${uid('local@t.test')}')`)))

// ── Aprobación y separación de funciones ─────────────────────────
const oAdmin = (await mkOrder(A)).data
const selfApprove = await call('POST', `/purchasing/orders/${oAdmin.id}/approve`, A, {})
check('creator cannot approve even as tenant_admin → 403', selfApprove.status === 403 && /Separación de funciones/.test(selfApprove.message ?? ''), fmt(selfApprove))
check('creator cannot reject their own order → 403', (await call('POST', `/purchasing/orders/${oAdmin.id}/reject`, A, { reason: 'Me arrepentí' })).status === 403)
check('buyer cannot approve (no permission) → 403', (await call('POST', `/purchasing/orders/${O1.id}/approve`, BUY, {})).status === 403)
check('warehouse cannot approve → 403', (await call('POST', `/purchasing/orders/${O1.id}/approve`, WH, {})).status === 403)
check('another user from another hospital → 404', (await call('POST', `/purchasing/orders/${O1.id}/approve`, B2, {})).status === 404)
const ap = await call('POST', `/purchasing/orders/${O1.id}/approve`, AP1, { note: 'Conforme' })
check('single approval approves an order under the threshold', ok(ap) && ap.data.status === 'approved' && ap.data.approvals.length === 1, fmt(ap))
check('approving again → 409', (await call('POST', `/purchasing/orders/${O1.id}/approve`, AP2, {})).status === 409)
check('history records the approval', (await call('GET', `/purchasing/orders/${O1.id}`, AP1)).data.history.map(h => h.toStatus).join() === 'pending_approval,approved')
const oRej = (await mkOrder(BUY)).data
check('reject needs a reason', (await call('POST', `/purchasing/orders/${oRej.id}/reject`, AP1, { reason: 'no' })).status === 400)
const rej = await call('POST', `/purchasing/orders/${oRej.id}/reject`, AP1, { reason: 'Precio fuera de mercado' })
check('reject cancels the order with the reason', ok(rej) && rej.data.status === 'cancelled' && /Precio fuera/.test(rej.data.statusReason), fmt(rej))
check('a cancelled order is final', (await call('POST', `/purchasing/orders/${oRej.id}/approve`, AP2, {})).status === 409)

// Sobre el tope: segundo aprobador
const big = await mkOrder(BUY, { lines: [{ medicationId: M2, quantity: 1000, unitPrice: 2000 }] })
check('order above the threshold requires 2 approvals', ok(big) && big.data.requiredApprovals === 2 && big.data.total === 2000000, fmt(big))
const b1 = await call('POST', `/purchasing/orders/${big.data.id}/approve`, AP1, {})
check('first approval leaves it pending', ok(b1) && b1.data.status === 'pending_approval' && b1.data.approvals.length === 1)
check('the same approver cannot approve twice → 409', (await call('POST', `/purchasing/orders/${big.data.id}/approve`, AP1, {})).status === 409)
check('DB: approving with only one approval is rejected', /requiere 2 aprobación/.test(sqlErr(`${ctx} update purchase_orders set status='approved' where id='${big.data.id}'`)))
check('changing the threshold afterwards does not alter the order (snapshot)', ok(await call('PUT', '/purchasing/settings', AP1, { secondApprovalThreshold: 5000000 })) && (await call('GET', `/purchasing/orders/${big.data.id}`, AP1)).data.requiredApprovals === 2)
await call('PUT', '/purchasing/settings', AP1, { secondApprovalThreshold: 1000000 })
const b2 = await call('POST', `/purchasing/orders/${big.data.id}/approve`, AP2, {})
check('second approver (different person) approves it', ok(b2) && b2.data.status === 'approved' && b2.data.approvals.length === 2, fmt(b2))
const big2 = (await mkOrder(BUY, { lines: [{ medicationId: M2, quantity: 1000, unitPrice: 2000 }] })).data
const rc2 = await Promise.all([call('POST', `/purchasing/orders/${big2.id}/approve`, AP1, {}), call('POST', `/purchasing/orders/${big2.id}/approve`, AP2, {})])
check('two approvers at the same time: both succeed and the order ends approved', rc2.every(ok) && sql(`${ctx} select status from purchase_orders where id='${big2.id}'`).endsWith('approved') && Number(sql(`${ctx} select count(*) from purchase_order_approvals where order_id='${big2.id}'`).split('\n').pop()) === 2, rc2.map(fmt).join(' | '))
const big3 = (await mkOrder(BUY, { lines: [{ medicationId: M2, quantity: 1000, unitPrice: 2000 }] })).data
const rc3 = await Promise.all([1, 2, 3].map(() => call('POST', `/purchasing/orders/${big3.id}/approve`, AP1, {})))
check('same approver 3 times simultaneously: exactly one counts, order stays pending', rc3.filter(ok).length === 1 && rc3.filter(r => r.status === 409).length === 2 && sql(`${ctx} select status from purchase_orders where id='${big3.id}'`).endsWith('pending_approval'), rc3.map(r => r.status).join())

// ── Recepción ────────────────────────────────────────────────────
const lot = (orderLine, qty, lotNumber, cost, extra = {}) => ({ orderLineId: orderLine, quantity: qty, ...(lotNumber ? { lotNumber, expiresOn: day(400) } : {}), unitCost: cost, ...extra })
const OL1 = O1.lines[0].id, OL2 = O1.lines[1].id
const recv = (id, key, lines, token = WH, extra = {}) => call('POST', `/purchasing/orders/${id}/receipts`, token, { idempotencyKey: key, lines, ...extra })
check('buyer cannot receive → 403', (await recv(O1.id, 'key-buyer-0001', [lot(OL1, 1, 'LX', 1)], BUY)).status === 403)
check('approver cannot receive → 403', (await recv(O1.id, 'key-appr-00001', [lot(OL1, 1, 'LX', 1)], AP1)).status === 403)
check('a pending order cannot be received → 409', (await recv(oAdmin.id, 'key-pend-00001', [lot(oAdmin.lines[0].id, 1, 'LX', 1)])).status === 409)
const adminRecv = await recv(O1.id, 'key-admin-0001', [{ orderLineId: OL1, quantity: 1, unitCost: 1 }], A)
check('tenant_admin who is not the creator/approver passes SoD (then fails on the missing lot data → 400)', adminRecv.status === 400, fmt(adminRecv))
const oSelf = (await mkOrder(A)).data
await call('POST', `/purchasing/orders/${oSelf.id}/approve`, AP1, {})
check('creator cannot receive their own order (even tenant_admin) → 403', (await recv(oSelf.id, 'key-self-00001', [lot(oSelf.lines[0].id, 1, 'LS', 1)], A)).status === 403)
check('medication line without lot → 400', (await recv(O1.id, 'key-nolot-0001', [{ orderLineId: OL1, quantity: 1, unitCost: 1 }])).status === 400)
check('free item with lot → 400', (await recv(O1.id, 'key-free-00001', [lot(OL2, 1, 'LZ', 1)])).status === 400)
check('line of another order → 400', (await recv(O1.id, 'key-other-0001', [lot(oSelf.lines[0].id, 1, 'LS', 1)])).status === 400)
check('expired lot → 400 and nothing is written', (await recv(O1.id, 'key-exp-000001', [{ orderLineId: OL1, quantity: 1, lotNumber: 'LE', expiresOn: day(-5), unitCost: 1 }])).status === 400 && Number(sql(`${ctx} select count(*) from purchase_receipts where order_id='${O1.id}'`).split('\n').pop()) === 0)
check('negative cost → 400', (await recv(O1.id, 'key-neg-000001', [lot(OL1, 1, 'LN', -1)])).status === 400)

const r1 = await recv(O1.id, 'key-recv-0001', [lot(OL1, 60, 'LOTE-A', 1010.25), lot(OL2, 3, null, 2500.1234)], WH, { deliveryNote: 'REM-77' })
check('partial receipt: RC- number, order partially_received', ok(r1) && /^RC-\d{6}$/.test(r1.data.number) && r1.data.orderStatus === 'partially_received' && r1.data.replayed === false, fmt(r1))
const inv = sql(`${ctx} select quantity_on_hand||'|'||unit_cost from inventory_items where medication_id='${M1}' and lot_number='LOTE-A'`).split('\n').pop()
check('the medication entered the inventory as a lot with cost (60 @ 1010.2500)', inv === '60|1010.2500', inv)
const mv = sql(`${ctx} select movement_type||'|'||quantity||'|'||unit_cost||'|'||(reference_id='${r1.data.id}') from stock_movements where inventory_item_id=(select id from inventory_items where lot_number='LOTE-A')`).split('\n').pop()
check('the stock movement is a costed receipt linked to the receipt', mv === 'receipt|60|1010.2500|true', mv)
check('the free item did not touch the inventory', Number(sql(`${ctx} select count(*) from inventory_items`).split('\n').pop()) === 1)
check('the receipt lines point to the lot and movement', r1.data.lines.find(l => l.lotNumber === 'LOTE-A')?.inventoryItemId && r1.data.lines.find(l => l.lotNumber === 'LOTE-A')?.stockMovementId)
const replay = await recv(O1.id, 'key-recv-0001', [lot(OL1, 60, 'LOTE-A', 1010.25), lot(OL2, 3, null, 2500.1234)], WH, { deliveryNote: 'REM-77' })
check('same idempotency key and payload → same receipt, replayed', ok(replay) && replay.data.replayed === true && replay.data.id === r1.data.id, fmt(replay))
check('replay did not duplicate stock or receipts', sql(`${ctx} select quantity_on_hand from inventory_items where lot_number='LOTE-A'`).endsWith('60') && Number(sql(`${ctx} select count(*) from purchase_receipts where order_id='${O1.id}'`).split('\n').pop()) === 1)
check('same key with a different payload → 409', (await recv(O1.id, 'key-recv-0001', [lot(OL1, 5, 'LOTE-A', 1010.25)])).status === 409)
const over = await recv(O1.id, 'key-over-00001', [lot(OL1, 41, 'LOTE-B', 1000)])
check('receiving more than ordered → 409 with a clear message', over.status === 409 && /más de lo pedido/.test(over.message ?? ''), fmt(over))
check('DB: receipt line beyond what was ordered is rejected (direct SQL)', /más de lo pedido/.test(sqlErr(`${ctx} insert into purchase_receipt_lines (tenant_id,receipt_id,order_line_id,quantity,lot_number,expires_on,unit_cost,inventory_item_id,stock_movement_id) select '${T.id}','${r1.data.id}','${OL1}',41,'LQ','${day(300)}',1,inventory_item_id,stock_movement_id from purchase_receipt_lines where receipt_id='${r1.data.id}' and lot_number='LOTE-A'`)))
check('DB: a medication line without inventory entry is rejected', /entrada al inventario/.test(sqlErr(`${ctx} insert into purchase_receipt_lines (tenant_id,receipt_id,order_line_id,quantity,unit_cost) values ('${T.id}','${r1.data.id}','${OL1}',1,1)`)))
check('DB: receipts are immutable', /append-only/.test(sqlErr(`${ctx} update purchase_receipts set notes='x' where id='${r1.data.id}'`)) && /append-only/.test(sqlErr(`${ctx} delete from purchase_receipt_lines where receipt_id='${r1.data.id}'`)))
check('DB: creator cannot be the receiver (direct SQL)', /Separación de funciones/.test(sqlErr(`${ctx} insert into purchase_receipts (tenant_id,facility_id,order_id,number,idempotency_key,request_hash,received_by) values ('${T.id}','${F1}','${O1.id}','RC-X','key-12345679','h','${BUYER}')`)))
check('cancel is refused once there are receipts → 409', (await call('POST', `/purchasing/orders/${O1.id}/cancel`, BUY, { reason: 'Intento tardío' })).status === 409)

// Recepciones simultáneas: pendiente 40, 6 intentos de 10 → exactamente 4 pasan
const racers = await Promise.all([0, 1, 2, 3, 4, 5].map(i => recv(O1.id, `key-race-000${i}`, [lot(OL1, 10, `LOTE-R${i}`, 1100)])))
check('6 simultaneous receipts of 10 over 40 pending: 4 win, 2 are 409 (never 500)', racers.filter(ok).length === 4 && racers.filter(r => r.status === 409).length === 2, racers.map(r => r.status).join())
check('line received exactly 100 (never above), order received', sql(`${ctx} select received_quantity from purchase_order_lines where id='${OL1}'`).endsWith('100') && sql(`${ctx} select status from purchase_orders where id='${O1.id}'`).endsWith('received'))
check('failed receipts left no stock behind (inventory ledger consistent)', (await call('GET', '/pharmacy/inventory/reconciliation', A)).data?.consistent === true && sql(`${ctx} select sum(quantity_on_hand) from inventory_items where medication_id='${M1}'`).endsWith('100'))
const dupKey = (await mkOrder(BUY)).data
await call('POST', `/purchasing/orders/${dupKey.id}/approve`, AP1, {})
const same = await Promise.all([1, 2, 3, 4, 5].map(() => recv(dupKey.id, 'key-same-00001', [lot(dupKey.lines[0].id, 20, 'LOTE-D', 900)])))
check('5 simultaneous requests with the SAME key: one receipt, the rest are replays', same.every(ok) && new Set(same.map(r => r.data.id)).size === 1 && Number(sql(`${ctx} select count(*) from purchase_receipts where order_id='${dupKey.id}'`).split('\n').pop()) === 1 && sql(`${ctx} select quantity_on_hand from inventory_items where lot_number='LOTE-D'`).endsWith('20'), same.map(fmt).join(' | '))
check('receiving into a received order → 409', (await recv(O1.id, 'key-late-00001', [lot(OL1, 1, 'LOTE-A', 1)])).status === 409)

// Cierre
check('close a fully received order needs a reason (400)', (await call('POST', `/purchasing/orders/${O1.id}/close`, BUY, { reason: 'ok' })).status === 400)
check('approver cannot close (needs purchase:write) → 403', (await call('POST', `/purchasing/orders/${O1.id}/close`, AP1, { reason: 'Todo recibido' })).status === 403)
const cl = await call('POST', `/purchasing/orders/${O1.id}/close`, BUY, { reason: 'Todo recibido conforme' })
check('close with reason', ok(cl) && cl.data.status === 'closed', fmt(cl))
check('closed is final: cancel/close again → 409', (await call('POST', `/purchasing/orders/${O1.id}/cancel`, BUY, { reason: 'Intento tardío' })).status === 409 && (await call('POST', `/purchasing/orders/${O1.id}/close`, BUY, { reason: 'Otra vez cerrar' })).status === 409)
const pClose = dupKey
check('close a partially received order (short close)', (await call('POST', `/purchasing/orders/${pClose.id}/close`, BUY, { reason: 'El proveedor no entregará el resto' })).data?.status === 'closed')
check('receiving after a short close → 409', (await recv(pClose.id, 'key-after-0001', [lot(pClose.lines[0].id, 1, 'LOTE-D', 900)])).status === 409)
const oCancel = (await mkOrder(BUY)).data
await call('POST', `/purchasing/orders/${oCancel.id}/approve`, AP1, {})
check('cancel an approved order without receipts', (await call('POST', `/purchasing/orders/${oCancel.id}/cancel`, BUY, { reason: 'Proveedor sin existencias' })).data?.status === 'cancelled')
const rq3 = (await call('POST', '/purchasing/requests', BUY, { justification: 'Solicitud para anular', lines: [{ description: 'Gasas estériles', quantity: 10 }] })).data
const oFromRq = (await call('POST', '/purchasing/orders', BUY, { supplierId: S1.id, requestId: rq3.id, lines: [{ requestLineId: rq3.lines[0].id, unitPrice: 100 }] })).data
await call('POST', `/purchasing/orders/${oFromRq.id}/cancel`, BUY, { reason: 'Se cambia de proveedor' })
check('request returns to pending after its order is cancelled', (await call('GET', `/purchasing/requests/${rq3.id}`, BUY)).data.status === 'pending')
check('a new order can be created from the freed request', ok(await call('POST', '/purchasing/orders', BUY, { supplierId: S1.id, requestId: rq3.id, lines: [{ requestLineId: rq3.lines[0].id, unitPrice: 90 }] })))

// ── Conciliación, indicadores, CSV ───────────────────────────────
const rec = await call('GET', `/purchasing/orders/${O1.id}/reconciliation`, BUY)
check('reconciliation: all lines complete and reconciled', ok(rec) && rec.data.reconciled === true && rec.data.totals.pendingQuantity === 0 && rec.data.totals.fulfillmentPct === 100, fmt(rec))
const l1 = rec.data.lines[0]
check('reconciliation: ordered 100, received 100, cost variance computed', l1.orderedQuantity === 100 && l1.receivedQuantity === 100 && l1.unitPrice === 1000.5 && l1.averageReceivedCost === 1046.15 && l1.priceVariancePct === 4.56, JSON.stringify(l1))
const recP = await call('GET', `/purchasing/orders/${pClose.id}/reconciliation`, BUY)
check('reconciliation of a short-closed order shows what is pending', recP.data.reconciled === false && recP.data.totals.pendingQuantity === 83 && recP.data.totals.fulfillmentPct < 100, fmt(recP))
const ind = await call('GET', '/purchasing/indicators', BUY)
check('indicators: fulfillment and spend by supplier', ok(ind) && ind.data.fulfillment.orders >= 2 && ind.data.fulfillment.fulfillmentPct > 0 && ind.data.spendBySupplier.length === 1 && ind.data.spendBySupplier[0].receivedValue > 0, fmt(ind))
check('indicators: on-time delivery', ind.data.fulfillment.completedWithExpectedDate >= 1 && ind.data.fulfillment.onTimePct === 100, JSON.stringify(ind.data.fulfillment))
check('indicators: invalid range → 400', (await call('GET', '/purchasing/indicators?from=2026-12-01&to=2026-01-01', BUY)).status === 400)
const exp = await fetch(`${process.env.BASE_URL ?? `http://127.0.0.1:${process.env.IT_API_PORT ?? 4999}/api/v1`}/purchasing/orders/export`, { headers: { authorization: `Bearer ${BUY}` } })
const csv = await exp.text()
check('CSV export: text/csv with header and one row per order', exp.status === 200 && /text\/csv/.test(exp.headers.get('content-type')) && csv.startsWith('number,created_at,supplier_code') && csv.trim().split('\n').length - 1 === Number(exp.headers.get('x-export-rows')), csv.slice(0, 120))
check('CSV export audited', Number(sql(`select count(*) from audit_logs where action='EXPORT' and resource_type='purchase_order'`)) === 1)
check('warehouse (read) can list orders; hospital B lists none', (await call('GET', '/purchasing/orders', WH)).status === 200 && (await call('GET', '/purchasing/orders', B2)).data?.length === 0)

// ── Aislamiento ──────────────────────────────────────────────────
const S2 = await supplier(B2)
check('hospital B cannot see hospital A order → 404', (await call('GET', `/purchasing/orders/${O1.id}`, B2)).status === 404)
check('hospital B cannot receive hospital A order → 404/403', [403, 404].includes((await recv(O1.id, 'key-rls-000001', [lot(OL1, 1, 'LOTE-A', 1)], B2)).status))
check('order to a supplier of ANOTHER hospital → 404', (await mkOrder(BUY, { supplierId: S2.id })).status === 404)
const appRows = t => execSync(`docker exec -e PGPASSWORD=app ${process.env.IT_PG_CONTAINER} psql -h 127.0.0.1 -U hospital_app -d hv -tAc "select set_config('app.tenant_id','${T2.T.id}',false); select count(*) from ${t}"`).toString().trim().split('\n').pop()
check('RLS (as hospital_app): hospital B sees none of A rows in any purchasing table', ['purchase_orders', 'purchase_order_lines', 'purchase_receipts', 'purchase_receipt_lines', 'purchase_requests', 'purchase_tax_rates', 'purchase_order_approvals', 'purchase_order_history'].every(t => appRows(t) === '0'))
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
const login2 = await call0('POST', '/auth/sign-in', null, { email: 'admin@t.test', password: 'Pass#2026x' })
const AF2 = (await call('POST', '/auth/context', login2.data.access_token, { tenantId: T.id, facilityId: F2 })).data?.access_token
check('another facility of the same hospital does not see the order → 404', (await call('GET', `/purchasing/orders/${O1.id}`, AF2)).status === 404 && (await call('GET', '/purchasing/orders', AF2)).data?.length === 0)

// ── Roles, separación de funciones y auditoría ───────────────────
const both = await call('POST', '/iam/memberships', A, { email: 'claims@t.test', roleIds: ['purchasing_buyer', 'purchasing_approver'].map(c => roles.find(r => r.code === c)?.id) })
check('assigning buyer + approver roles to one person is refused (separation of duties)', !ok(both), fmt(both))
const both2 = await call('POST', '/iam/memberships', A, { email: 'cartera@t.test', roleIds: ['purchasing_approver', 'warehouse_receiver'].map(c => roles.find(r => r.code === c)?.id) })
check('assigning approver + receiver roles to one person is refused', !ok(both2), fmt(both2))
const cnt = (res, action) => Number(sql(`select count(*) from audit_logs where resource_type='${res}' and action='${action}'`))
check('mutations audited (requests, orders, approvals, receipts, settings, taxes)', ['purchase_request', 'purchase_order', 'purchase_receipt', 'purchase_settings', 'purchase_tax_rate'].every(t => Number(sql(`select count(*) from audit_logs where resource_type='${t}' and action<>'READ'`)) > 0))
check('price reads audited (order detail/list, receipts, reconciliation, indicators)', cnt('purchase_order', 'READ') > 0 && cnt('purchase_order_reconciliation', 'READ') > 0 && cnt('purchase_indicators', 'READ') > 0)
check('receipt reads audited', (await call('GET', `/purchasing/orders/${O1.id}/receipts`, BUY)).data?.length === 5 && cnt('purchase_receipt', 'READ') === 1)
check('replayed receipts are not audited twice', Number(sql(`select count(*) from audit_logs where resource_type='purchase_receipt' and action='CREATE'`)) === Number(sql(`${ctx} select count(*) from purchase_receipts`).split('\n').pop()))
check('state changes audited with before/after', Number(sql(`select count(*) from audit_logs where resource_type='purchase_order' and action='STATE_CHANGE' and before_summary is not null`)) >= 5)
check('every purchasing table has RLS enabled', sql(`select count(*) from pg_tables where tablename like 'purchase\\_%' and rowsecurity`) === '10')
report()
