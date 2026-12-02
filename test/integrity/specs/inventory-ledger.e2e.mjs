// Fase 3 · 7.3–7.4: el saldo sale SOLO del libro de movimientos; movimientos manuales validados; bajas grandes con aprobación de otra persona.
import { call, check, day, fmt, ok, receiveLot, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, tokens } = await setupTenant('il', 'admin@t.test', [['local@t.test', ['pharmacist']], ['claims@t.test', ['pharmacist']]])
const PH = tokens['local@t.test'], PH2 = tokens['claims@t.test']
const ctxSql = q => sql(`select set_config('app.tenant_id','${T.id}',false); ${q}`)
const ctxErr = q => sqlErr(`select set_config('app.tenant_id','${T.id}',false); ${q}`)
const qty = id => Number(ctxSql(`select quantity_on_hand from inventory_items where id='${id}'`).split('\n').pop())
const ledger = id => Number(ctxSql(`select coalesce(sum(quantity),0) from stock_movements where inventory_item_id='${id}'`).split('\n').pop())
const med = async (code, extra = {}) => (await call('POST', '/pharmacy/medications', PH, { code, name: `Med ${code}`, activeIngredient: `Principio ${code}`, concentration: '10 mg', unitOfMeasure: 'tableta', ...extra })).data?.id
const move = body => call('POST', '/pharmacy/inventory/movements', PH, body)

// ── Entradas ──────────────────────────────────────────────────────
const M = await med('M1')
const lot1 = await call('POST', '/pharmacy/inventory/lots', PH, { medicationId: M, lotNumber: 'L-100', expiresOn: day(200), unitCost: 500, quantity: 40, reason: 'Factura 451' })
check('receive a new lot', ok(lot1) && lot1.data?.quantityOnHand === 40, fmt(lot1))
const L1 = lot1.data.id
check('same lot + same expiry adds to the lot', ok(await call('POST', '/pharmacy/inventory/lots', PH, { medicationId: M, lotNumber: 'L-100', expiresOn: day(200), unitCost: 500, quantity: 10 })) && qty(L1) === 50)
check('same lot number with a different expiry → 409', (await call('POST', '/pharmacy/inventory/lots', PH, { medicationId: M, lotNumber: 'L-100', expiresOn: day(300), unitCost: 500, quantity: 5 })).status === 409)
check('expired lot cannot be received → 400', (await call('POST', '/pharmacy/inventory/lots', PH, { medicationId: M, lotNumber: 'OLD', expiresOn: day(-1), unitCost: 500, quantity: 5 })).status === 400)
const INACTIVE = await med('M2')
await call('PATCH', `/pharmacy/medications/${INACTIVE}/status`, PH, { status: 'inactive' })
check('stock of an inactive medication cannot be received → 409', (await call('POST', '/pharmacy/inventory/lots', PH, { medicationId: INACTIVE, lotNumber: 'X', expiresOn: day(100), unitCost: 500, quantity: 5 })).status === 409)

// ── Movimientos manuales validados ────────────────────────────────
check('movement on an unknown lot → 404 (lots are never created implicitly)', (await move({ inventoryItemId: '00000000-0000-4000-8000-000000000000', movementType: 'receipt', quantity: 5, reason: 'x' })).status === 404)
check('manual "dispense" is not allowed (only receipt/adjustment) → 400', (await move({ inventoryItemId: L1, movementType: 'dispense', quantity: -1, reason: 'x' })).status === 400)
check('negative receipt → 400', (await move({ inventoryItemId: L1, movementType: 'receipt', quantity: -5, reason: 'x' })).status === 400)
check('adjustment without a catalog reason → 400', (await move({ inventoryItemId: L1, movementType: 'adjustment', quantity: -2, reason: 'x' })).status === 400)
check('adjustment with an unknown reason code → 400', (await move({ inventoryItemId: L1, movementType: 'adjustment', quantity: -2, reasonCode: 'robo_hormiga', reason: 'x' })).status === 400)
const small = await move({ inventoryItemId: L1, movementType: 'adjustment', quantity: -3, reasonCode: 'conteo_fisico', reason: 'Diferencia en conteo físico' })
check('small adjustment (−3) applied directly', ok(small) && small.data?.applied === true && qty(L1) === 47, fmt(small))
check('movement stores its reason code', ctxSql(`select reason_code from stock_movements where inventory_item_id='${L1}' and movement_type='adjustment'`).split('\n').pop() === 'conteo_fisico')
const tiny = await receiveLot(PH, M, 'L-TINY', day(100), 2)
const neg = await move({ inventoryItemId: tiny, movementType: 'adjustment', quantity: -3, reasonCode: 'averia', reason: 'Baja mayor al saldo' })
check('adjustment that would leave the lot below zero → 409 (enforced by the DB ledger)', neg.status === 409 && qty(tiny) === 2, fmt(neg))

// ── Bajas grandes: aprobación de otra persona ────────────────────
const big = await move({ inventoryItemId: L1, movementType: 'adjustment', quantity: -15, reasonCode: 'averia', reason: 'Nevera dañada, pérdida de cadena de frío' })
check('large write-off (−15 > 10) is NOT applied: pending approval', ok(big) && big.data?.pendingApproval === true && qty(L1) === 47, fmt(big))
const reqId = big.data?.request?.id
check('the requester cannot approve their own write-off (403)', (await call('POST', `/pharmacy/inventory/adjustments/${reqId}/decision`, PH, { approve: true })).status === 403)
const before = qty(L1)
const appr = await call('POST', `/pharmacy/inventory/adjustments/${reqId}/decision`, PH2, { approve: true, note: 'Verificado con acta de daño' })
check('another pharmacist approves → the write-off is applied', ok(appr) && appr.data?.status === 'approved' && qty(L1) === before - 15, fmt(appr))
check('a decided request cannot be decided again → 409', (await call('POST', `/pharmacy/inventory/adjustments/${reqId}/decision`, PH2, { approve: false })).status === 409)
const big2 = await move({ inventoryItemId: L1, movementType: 'adjustment', quantity: -12, reasonCode: 'perdida', reason: 'Faltante en inventario' })
const rej = await call('POST', `/pharmacy/inventory/adjustments/${big2.data?.request?.id}/decision`, PH2, { approve: false, note: 'Recontar antes de dar de baja' })
check('rejected write-off leaves stock untouched', ok(rej) && rej.data?.status === 'rejected' && qty(L1) === before - 15, fmt(rej))
check('pending/decided requests are listed', ((await call('GET', '/pharmacy/inventory/adjustments', PH)).data ?? []).length === 2)

// ── El saldo es el libro mayor ────────────────────────────────────
const L2 = await receiveLot(PH, M, 'L-200', day(100), 5)
const race = await Promise.all(Array.from({ length: 10 }, () => move({ inventoryItemId: L2, movementType: 'adjustment', quantity: -1, reasonCode: 'conteo_fisico', reason: 'Ajuste concurrente' })))
check('10 concurrent −1 adjustments on a lot of 5 → exactly 5 applied, rest rejected (409)', race.filter(ok).length === 5 && race.filter(r => r.status === 409).length === 5 && qty(L2) === 0, race.map(r => r.status).join(','))
check('balance always equals the sum of movements', qty(L1) === ledger(L1) && qty(L2) === ledger(L2))
const rec = await call('GET', '/pharmacy/inventory/reconciliation', PH)
check('reconciliation endpoint: no mismatches', ok(rec) && rec.data?.consistent === true, fmt(rec))
check('DB: balance cannot be edited directly (even by the owner)', /only through stock movements/.test(ctxErr(`update inventory_items set quantity_on_hand=999 where id='${L1}'`)))
check('DB: lot identity cannot change', /identity/.test(ctxErr(`update inventory_items set expires_on='2099-01-01' where id='${L1}'`)))
check('DB: lots cannot be deleted', /cannot be deleted/.test(ctxErr(`delete from inventory_items where id='${L1}'`)))
check('DB: a lot cannot be born with stock', /starts at 0/.test(ctxErr(`insert into inventory_items (tenant_id, facility_id, medication_id, lot_number, expires_on, quantity_on_hand) select tenant_id, facility_id, medication_id, 'FAKE', expires_on, 50 from inventory_items where id='${L1}'`)))
check('DB: movements are append-only', /append-only/.test(ctxErr(`update stock_movements set quantity=1 where inventory_item_id='${L1}'`)))
void uid
report()
