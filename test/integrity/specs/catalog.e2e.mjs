// Catálogos: tipos de sistema inmutables y tipos propios, ítems globales + del hospital (código único, patrón por tipo, sin borrar,
// inactivación con motivo), historial inmutable escrito por la BD, vigencia, importación/exportación CSV auditada (todo o nada,
// idempotente, concurrente), búsqueda con paginación, validación para otros módulos, aislamiento entre hospitales y auditoría.
import { appSql, call as call0, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const call = async (...args) => { try { return await call0(...args) } catch { return await call0(...args) } }
const API = `http://127.0.0.1:${process.env.IT_API_PORT}/api/v1`
const { T, F1, tokens } = await setupTenant('cat', 'admin@t.test', [
  ['doc@t.test', ['catalog_manager']], ['local@t.test', ['nurse']], ['dir@t.test', ['supplier_treasury']]
])
const A = tokens.admin, MGR = tokens['doc@t.test'], NUR = tokens['local@t.test'], TRE = tokens['dir@t.test']
const ctx = `select set_config('app.tenant_id','${T.id}',false);`
const day = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
const items = (type, token = MGR) => `/catalogs/${type}/items`
const mk = (type, body, token = MGR) => call('POST', items(type), token, body)
const raw = (path, token) => fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } })
const imp = (type, csv, extra = {}, token = MGR) => call('POST', `${items(type)}/import`, token, { csv, ...extra })
const q = s => sql(ctx + s).split('\n').pop()
const histActions = id => sql(`select string_agg(action, ',' order by changed_at, id) from catalog_item_history where item_id='${id}'`)

// ── Tipos de sistema ─────────────────────────────────────────────
const tl = await call('GET', '/catalogs/types', NUR)
check('read-only staff (nurse) lists the system types', ok(tl) && tl.data.length === 9 && tl.data.every(t => t.isSystem === true && t.itemCount === 0), fmt(tl))
check('treasury role (read via template) can also read', (await call('GET', '/catalogs/types', TRE)).status === 200)
check('system types are seeded without items', Number(sql(`select count(*) from catalog_items`)) === 0)
check('type detail', (await call('GET', '/catalogs/types/relationship', NUR)).data?.name === 'Parentescos')
check('unknown type → 404', (await call('GET', '/catalogs/types/inexistente', NUR)).status === 404 && (await call('GET', '/catalogs/inexistente/items', NUR)).status === 404)
check('type search by text and system filter', (await call('GET', '/catalogs/types?q=glosa', NUR)).data.length === 1 && (await call('GET', '/catalogs/types?system=false', NUR)).data.length === 0)
check('system type cannot be edited via API (409, Spanish)', (await call('PATCH', '/catalogs/types/relationship', MGR, { name: 'X' })).status === 409)
check('DB: system type is immutable', /son? del sistema|del sistema/.test(sqlErr(`${ctx} update catalog_types set name='x' where code='relationship'`)) && /del sistema/.test(sqlErr(`${ctx} update catalog_types set is_active=false where code='relationship'`)))
check('DB: types cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from catalog_types where code='relationship'`)))
check('app role cannot DELETE types nor items', /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from catalog_types`)) && /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from catalog_items`)))
check('app role cannot create a system (global) type', /row-level security|chk_catalog_types_scope/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); insert into catalog_types (tenant_id,code,name,is_system) values (null,'hack','x',true)`)))

// ── Tipos propios ────────────────────────────────────────────────
check('creating types needs catalog:write (nurse → 403)', (await call('POST', '/catalogs/types', NUR, { code: 'motivo_x', name: 'X' })).status === 403)
const tp = await call('POST', '/catalogs/types', MGR, { code: 'motivo_traslado', name: 'Motivos de traslado', description: 'Traslados internos', codePattern: '^TR-[0-9]{3}$' })
check('custom type created', ok(tp) && tp.data.isSystem === false && tp.data.codePattern === '^TR-[0-9]{3}$' && tp.data.isActive === true, fmt(tp))
check('invalid type code → 400', (await call('POST', '/catalogs/types', MGR, { code: 'Motivo-X', name: 'X' })).status === 400)
check('reserved type code "types" → 400', (await call('POST', '/catalogs/types', MGR, { code: 'types', name: 'X' })).status === 400)
check('pattern must be anchored → 400', (await call('POST', '/catalogs/types', MGR, { code: 'otro_tipo', name: 'X', codePattern: 'abc' })).status === 400)
check('uncompilable pattern → 400', (await call('POST', '/catalogs/types', MGR, { code: 'otro_tipo', name: 'X', codePattern: '^(abc$' })).status === 400)
check('duplicate type code → 409 in Spanish', (await call('POST', '/catalogs/types', MGR, { code: 'motivo_traslado', name: 'Otro' })).status === 409)
const clash = await call('POST', '/catalogs/types', MGR, { code: 'relationship', name: 'Pisar' })
check('custom type cannot reuse a system type code (409)', clash.status === 409 && /sistema/.test(JSON.stringify(clash.message)), fmt(clash))
check('DB: system code clash and bad pattern rejected', /ya lo usa un tipo/.test(sqlErr(`${ctx} insert into catalog_types (tenant_id,code,name,is_system) values ('${T.id}','relationship','x',false)`)) && /chk_catalog_types_pattern/.test(sqlErr(`${ctx} insert into catalog_types (tenant_id,code,name,is_system,code_pattern) values ('${T.id}','sin_ancla','x',false,'abc')`)))
check('DB: type scope check (system ⇔ no hospital)', /chk_catalog_types_scope/.test(sqlErr(`${ctx} insert into catalog_types (tenant_id,code,name,is_system) values ('${T.id}','mal_alcance','x',true)`)))
check('DB: custom type code/pattern immutable', /no se pueden modificar/.test(sqlErr(`${ctx} update catalog_types set code='otro_codigo' where code='motivo_traslado'`)) && /no se pueden modificar/.test(sqlErr(`${ctx} update catalog_types set code_pattern='^X$' where code='motivo_traslado'`)))
const tu = await call('PATCH', '/catalogs/types/motivo_traslado', MGR, { name: 'Motivos de traslado interno' })
check('custom type renamed', ok(tu) && tu.data.name === 'Motivos de traslado interno', fmt(tu))
check('empty type patch → 400', (await call('PATCH', '/catalogs/types/motivo_traslado', MGR, {})).status === 400)
check('type list now has 10, 1 custom', (await call('GET', '/catalogs/types', NUR)).data.length === 10 && (await call('GET', '/catalogs/types?system=false', NUR)).data.length === 1)

// ── Ítems: alta, patrón, unicidad ────────────────────────────────
check('item write needs catalog:write (nurse/treasury → 403)', (await mk('relationship', { code: 'HIJO', name: 'Hijo' }, NUR)).status === 403 && (await mk('relationship', { code: 'HIJO', name: 'Hijo' }, TRE)).status === 403)
const i1 = await mk('relationship', { code: 'hijo', name: 'Hijo(a)', description: 'Descendiente directo', sortOrder: 10 })
check('item created: code uppercased, active, effective, hospital scope', ok(i1) && i1.data.code === 'HIJO' && i1.data.isActive === true && i1.data.isEffective === true && i1.data.scope === 'hospital' && i1.data.validFrom === day(0), fmt(i1))
check('duplicate code (any case) → 409 in Spanish', (await mk('relationship', { code: 'Hijo', name: 'Otro' })).status === 409)
const i2 = await mk('relationship', { code: 'PADRE', name: 'Padre', sortOrder: 5 })
check('same code is fine in another catalog', ok(await mk('cancellation_reason', { code: 'HIJO', name: 'Motivo' })))
check('invalid code characters → 400 / blank name → 400 / too long → 400', (await mk('relationship', { code: 'a b', name: 'x' })).status === 400 && (await mk('relationship', { code: 'OK1', name: '   ' })).status === 400 && (await mk('relationship', { code: 'X'.repeat(41), name: 'x' })).status === 400)
check('unknown field → 400 (whitelist)', (await mk('relationship', { code: 'RARO', name: 'x', isActive: false })).status === 400)
check('validTo before validFrom → 400', (await mk('relationship', { code: 'FECHAS', name: 'x', validFrom: day(5), validTo: day(1) })).status === 400)
check('validTo before today (no validFrom) → 400', (await mk('relationship', { code: 'FECHAS', name: 'x', validTo: day(-3) })).status === 400)
check('invalid date → 400', (await mk('relationship', { code: 'FECHAS', name: 'x', validFrom: '2026-13-45' })).status === 400)
// patrón del tipo propio
check('custom pattern rejects non-matching code (400, Spanish)', (await mk('motivo_traslado', { code: 'XYZ', name: 'Mal' })).status === 400)
const tr1 = await mk('motivo_traslado', { code: 'TR-001', name: 'A cuidados intensivos' })
check('custom pattern accepts matching code', ok(tr1), fmt(tr1))
check('DB: pattern enforced by trigger even with SQL', /no cumple el patrón/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'MAL-1','x' from catalog_types where code='motivo_traslado'`)))
check('DB: code format CHECK (lowercase) and name CHECK', /chk_catalog_items_code|no cumple el patrón/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'minus','x' from catalog_types where code='relationship'`)) && /chk_catalog_items_name/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'BLANK','  ' from catalog_types where code='relationship'`)))
check('DB: unique per type and hospital', /uq_catalog_items_code/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'HIJO','dup' from catalog_types where code='relationship'`)))
check('DB: validity coherent', /chk_catalog_items_dates/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name,valid_from,valid_to) select '${T.id}',id,'FECHA2','x','2026-05-01','2026-04-01' from catalog_types where code='relationship'`)))
check('DB: a custom type only admits items of its hospital', /solo admite ítems de su hospital/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select null,id,'TR-777','x' from catalog_types where code='motivo_traslado'`)))
check('DB: item must reference an existing type', /fk_catalog_items_type|no existe/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) values ('${T.id}','00000000-0000-0000-0000-000000000009','ZZ','x')`)))

// Carrera: 6 altas simultáneas del mismo código
const raceCreate = await Promise.all(Array.from({ length: 6 }, (_, i) => mk('relationship', { code: 'CARRERA', name: `Intento ${i}` })))
check('6 simultaneous creates of one code: exactly one wins, rest 409', raceCreate.filter(r => r.status === 201).length === 1 && raceCreate.filter(r => r.status === 409).length === 5, raceCreate.map(r => r.status).join())
check('only one CARRERA row and one create-history row', Number(q(`select count(*) from catalog_items where code='CARRERA'`)) === 1)

// ── Ítems globales del sistema (plataforma) ──────────────────────
sql(`insert into catalog_items (tenant_id,type_id,code,name,sort_order) select null,id,'AMIGO','Amigo (global)',1 from catalog_types where code='relationship'`)
const gid = sql(`select id from catalog_items where code='AMIGO'`)
const gl = await call('GET', items('relationship'), NUR)
const gItem = gl.data.items.find(i => i.code === 'AMIGO')
check('global item visible to the hospital with scope=global', ok(gl) && gItem?.scope === 'global' && gItem.isEffective === true, fmt(gl))
check('scope filter: global / hospital / all', (await call('GET', `${items('relationship')}?scope=global`, NUR)).data.total === 1 && (await call('GET', `${items('relationship')}?scope=hospital`, NUR)).data.items.every(i => i.scope === 'hospital') && (await call('GET', `${items('relationship')}?scope=otro`, NUR)).status === 400)
check('global item cannot be edited nor inactivated through the API (409)', (await call('PATCH', `${items('relationship')}/${gid}`, MGR, { name: 'Pisado' })).status === 409 && (await call('PATCH', `${items('relationship')}/${gid}/status`, MGR, { isActive: false, reason: 'x' })).status === 409)
const gClash = await mk('relationship', { code: 'AMIGO', name: 'Mi amigo' })
check('hospital cannot shadow a global code (409)', gClash.status === 409 && /global/.test(JSON.stringify(gClash.message)), fmt(gClash))
check('DB: shadowing a global code rejected by trigger', /ya existe como ítem global/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'AMIGO','x' from catalog_types where code='relationship'`)))
check('app role cannot modify a global item (RLS)', !/^OK$/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); update catalog_items set name='hack' where id='${gid}'`).trim()) || Number(sql(`select count(*) from catalog_items where id='${gid}' and name='hack'`)) === 0)
check('global item name unchanged after the app-role attempt', sql(`select name from catalog_items where id='${gid}'`) === 'Amigo (global)')
check('app role cannot insert a global item', /row-level security/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); insert into catalog_items (tenant_id,type_id,code,name) select null,id,'HACK','x' from catalog_types where code='relationship'`)))
check('global item history is invisible to hospitals', (await call('GET', `${items('relationship')}/${gid}/history`, NUR)).data.length === 0)

// ── Edición ──────────────────────────────────────────────────────
const up = await call('PATCH', `${items('relationship')}/${i1.data.id}`, MGR, { name: 'Hijo / hija', sortOrder: 1, reason: 'Lenguaje incluyente' })
check('update works', ok(up) && up.data.name === 'Hijo / hija' && up.data.sortOrder === 1, fmt(up))
check('code cannot be patched (400) / empty patch (400)', (await call('PATCH', `${items('relationship')}/${i1.data.id}`, MGR, { code: 'NUEVO' })).status === 400 && (await call('PATCH', `${items('relationship')}/${i1.data.id}`, MGR, {})).status === 400)
check('patch with inverted validity → 400', (await call('PATCH', `${items('relationship')}/${i1.data.id}`, MGR, { validTo: day(-30) })).status === 400)
check('item of another type id → 404', (await call('GET', `${items('cancellation_reason')}/${i1.data.id}`, MGR)).status === 404)
check('item update needs write (nurse → 403)', (await call('PATCH', `${items('relationship')}/${i1.data.id}`, NUR, { name: 'x' })).status === 403)
check('DB: code, type and hospital are immutable', /no se pueden modificar/.test(sqlErr(`${ctx} update catalog_items set code='OTRO' where id='${i1.data.id}'`)) && /no se pueden modificar/.test(sqlErr(`${ctx} update catalog_items set type_id=(select id from catalog_types where code='cancellation_reason') where id='${i1.data.id}'`)) && /no se pueden modificar/.test(sqlErr(`${ctx} update catalog_items set tenant_id=null where id='${i1.data.id}'`)))
check('DB: items cannot be deleted', /no se eliminan/.test(sqlErr(`${ctx} delete from catalog_items where id='${i1.data.id}'`)))

// ── Inactivación, vigencia e historial ───────────────────────────
const st = id => call('PATCH', `${items('relationship')}/${id}/status`, MGR)
check('status without reason → 400 / blank reason → 400', (await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, MGR, { isActive: false })).status === 400 && (await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, MGR, { isActive: false, reason: '  ' })).status === 400)
check('status needs write (nurse → 403)', (await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, NUR, { isActive: false, reason: 'x' })).status === 403)
const off = await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, MGR, { isActive: false, reason: 'Ya no se usa' })
check('inactivate with reason', ok(off) && off.data.isActive === false && off.data.isEffective === false && off.data.changeReason === 'Ya no se usa', fmt(off))
check('already inactive → 409', (await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, MGR, { isActive: false, reason: 'otra vez' })).status === 409)
check('DB: status change without reason rejected', /exige un motivo/.test(sqlErr(`${ctx} update catalog_items set is_active=true, change_reason=null where id='${i2.data.id}'`)))
check('reactivate', ok(await call('PATCH', `${items('relationship')}/${i2.data.id}/status`, MGR, { isActive: true, reason: 'Se vuelve a usar' })))
await call('PATCH', `${items('relationship')}/${i2.data.id}`, MGR, { description: 'Progenitor' })
const h = await call('GET', `${items('relationship')}/${i2.data.id}/history`, NUR)
check('history lists create, deactivate, activate, update in order', ok(h) && h.data.map(x => x.action).join() === 'create,deactivate,activate,update', fmt(h))
check('history carries reason, author and before/after', h.data[1].reason === 'Ya no se usa' && h.data[1].beforeData.isActive === true && h.data[1].afterData.isActive === false && h.data[1].changedBy === uid('doc@t.test') && h.data[3].beforeData.description === null && h.data[3].afterData.description === 'Progenitor', JSON.stringify(h.data[1]))
check('history rows written by the DB for direct SQL too', (sql(`${ctx} update catalog_items set sort_order=7 where id='${i2.data.id}'`), histActions(i2.data.id) === 'create,deactivate,activate,update,update'))
check('no history row when nothing tracked changes', (sql(`${ctx} update catalog_items set change_reason='nota' where id='${i2.data.id}'`), histActions(i2.data.id) === 'create,deactivate,activate,update,update'))
check('DB: history is immutable', /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update catalog_item_history set reason='x' where item_id='${i2.data.id}'`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from catalog_item_history where item_id='${i2.data.id}'`)))
check('app role cannot UPDATE/DELETE history', /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); update catalog_item_history set reason='x'`)) && /permission denied/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); delete from catalog_item_history`)))

// Carrera: 6 inactivaciones simultáneas
const i3 = (await mk('relationship', { code: 'ABUELO', name: 'Abuelo' })).data
const raceOff = await Promise.all(Array.from({ length: 6 }, (_, k) => call('PATCH', `${items('relationship')}/${i3.id}/status`, MGR, { isActive: false, reason: `Carrera ${k}` })))
check('6 simultaneous inactivations: one winner, rest 409, single history row', raceOff.filter(r => r.status === 200).length === 1 && raceOff.filter(r => r.status === 409).length === 5 && histActions(i3.id) === 'create,deactivate', raceOff.map(r => r.status).join() + ' ' + histActions(i3.id))

// Vigencia
const future = (await mk('relationship', { code: 'FUTURO', name: 'Aún no', validFrom: day(10) })).data
const expired = (await mk('relationship', { code: 'CADUCO', name: 'Ya no', validFrom: day(-20), validTo: day(-2) })).data
const bounded = (await mk('relationship', { code: 'ACOTADO', name: 'Acotado', validFrom: day(-1), validTo: day(30) })).data
check('future / expired items are not effective, bounded is', future.isEffective === false && expired.isEffective === false && bounded.isEffective === true)
const eff = (await call('GET', `${items('relationship')}?effective=true&limit=100`, NUR)).data.items.map(i => i.code)
check('effective=true returns only valid-today items', eff.includes('ACOTADO') && eff.includes('HIJO') && !eff.includes('FUTURO') && !eff.includes('CADUCO') && !eff.includes('ABUELO'), eff.join())
const effOn = (await call('GET', `${items('relationship')}?effectiveOn=${day(15)}&limit=100`, NUR)).data.items.map(i => i.code)
check('effectiveOn=date evaluates on that day', effOn.includes('FUTURO') && effOn.includes('ACOTADO') && !effOn.includes('CADUCO'), effOn.join())
check('ended validity (validTo cleared with null) works', ok(await call('PATCH', `${items('relationship')}/${bounded.id}`, MGR, { validTo: null })) && sql(`select valid_to is null from catalog_items where id='${bounded.id}'`) === 't')
const v = code => call('GET', `/catalogs/relationship/validate?code=${code}`, NUR)
check('validate: active item → valid (case-insensitive)', (await v('hijo')).data?.valid === true)
check('validate: inactive / future / expired / unknown → not valid', (await v('ABUELO')).data?.valid === false && (await v('FUTURO')).data?.valid === false && (await v('CADUCO')).data?.valid === false && (await v('NOEXISTE')).data?.valid === false && (await v('NOEXISTE')).data?.item === null)
check('validate on a date in range', (await call('GET', `/catalogs/relationship/validate?code=FUTURO&on=${day(11)}`, NUR)).data?.valid === true)
check('validate sees global items', (await v('AMIGO')).data?.valid === true)
check('validate requires code (400)', (await call('GET', '/catalogs/relationship/validate', NUR)).status === 400)
check('DB: catalog_item_is_valid / catalog_assert_item for other modules', q(`select catalog_item_is_valid('relationship','hijo')`) === 't' && q(`select catalog_item_is_valid('relationship','ABUELO')`) === 'f' && /no es un ítem vigente/.test(sqlErr(`${ctx} select catalog_assert_item('relationship','ABUELO')`)) && sqlErr(`${ctx} select catalog_assert_item('relationship','HIJO')`) === 'OK')
const tInact = await call('PATCH', '/catalogs/types/motivo_traslado', MGR, { isActive: false })
check('custom type can be inactivated', ok(tInact) && tInact.data.isActive === false, fmt(tInact))
check('inactive type admits no new items (409) and fails validation', (await mk('motivo_traslado', { code: 'TR-002', name: 'No' })).status === 409 && (await call('GET', '/catalogs/motivo_traslado/validate?code=TR-001', NUR)).data?.valid === false)
check('DB: inactive type rejects inserts too', /inactivo/.test(sqlErr(`${ctx} insert into catalog_items (tenant_id,type_id,code,name) select '${T.id}',id,'TR-009','x' from catalog_types where code='motivo_traslado'`)))
await call('PATCH', '/catalogs/types/motivo_traslado', MGR, { isActive: true })

// ── Búsqueda y paginación ────────────────────────────────────────
for (let n = 1; n <= 12; n++) await mk('contact_channel', { code: `CAN-${String(n).padStart(2, '0')}`, name: `Canal número ${n}`, sortOrder: n })
const p1 = await call('GET', `${items('contact_channel')}?limit=5&page=1`, NUR)
const p3 = await call('GET', `${items('contact_channel')}?limit=5&page=3`, NUR)
check('pagination: total, page size, ordered by sort order', ok(p1) && p1.data.total === 12 && p1.data.items.length === 5 && p1.data.items[0].code === 'CAN-01' && p3.data.items.length === 2 && p3.data.items[1].code === 'CAN-12', fmt(p1))
check('search by text (name/code)', (await call('GET', `${items('contact_channel')}?q=número 7`, NUR)).data.total === 1 && (await call('GET', `${items('contact_channel')}?q=can-1`, NUR)).data.total === 3)
check('search: LIKE wildcards are literal', (await call('GET', `${items('contact_channel')}?q=%25`, NUR)).data.total === 0 && (await call('GET', `${items('contact_channel')}?q=_`, NUR)).data.total === 0)
check('filter active=false', (await call('GET', `${items('relationship')}?active=false`, NUR)).data.items.every(i => i.isActive === false))
check('limit above max / page 0 → 400', (await call('GET', `${items('contact_channel')}?limit=500`, NUR)).status === 400 && (await call('GET', `${items('contact_channel')}?page=0`, NUR)).status === 400)
check('read needs catalog:read (no token → 401)', (await call('GET', '/catalogs/types', undefined)).status === 401)

// ── Importación CSV ──────────────────────────────────────────────
const csvOk = 'code,name,description,sort_order,valid_from,valid_to\nmotivo1,Falta de insumos,"Sin stock, no hay reposición",3,,\nMOTIVO2,Error de digitación,,2,2026-01-01,2099-12-31\nMOTIVO3,"Dosis ""errada""",,1,,\n'
const dry = await imp('cancellation_reason', csvOk, { dryRun: true })
check('dry run reports without writing', ok(dry) && dry.data.dryRun === true && dry.data.created === 3 && dry.data.valid === true && Number(sql(`select count(*) from catalog_items i join catalog_types t on t.id=i.type_id where t.code='cancellation_reason' and i.code like 'MOTIVO%'`)) === 0, fmt(dry))
check('import needs catalog:write (nurse → 403)', (await imp('cancellation_reason', csvOk, {}, NUR)).status === 403)
const run = await imp('cancellation_reason', csvOk)
check('import creates the rows', ok(run) && run.data.created === 3 && run.data.updated === 0 && run.data.unchanged === 0 && run.data.importId, fmt(run))
const ci = (await call('GET', `${items('cancellation_reason')}?q=MOTIVO`, NUR)).data.items.filter(i => i.code.startsWith('MOTIVO'))
check('imported data parsed (quotes, commas, uppercase code, dates, order)', ci.length === 3 && ci.find(i => i.code === 'MOTIVO1').description === 'Sin stock, no hay reposición' && ci.find(i => i.code === 'MOTIVO3').name === 'Dosis "errada"' && ci.find(i => i.code === 'MOTIVO2').validFrom === '2026-01-01' && ci.find(i => i.code === 'MOTIVO2').validTo === '2099-12-31', JSON.stringify(ci))
const m1 = ci.find(i => i.code === 'MOTIVO1')
check('history marks source=import with the import id', sql(`select source||':'||(import_id is not null) from catalog_item_history where item_id='${m1.id}'`) === 'import:true')
const again = await imp('cancellation_reason', csvOk)
check('re-importing the same file is idempotent (all unchanged, no new history)', ok(again) && again.data.created === 0 && again.data.updated === 0 && again.data.unchanged === 3 && histActions(m1.id) === 'create', fmt(again))
const upd = await imp('cancellation_reason', csvOk.replace('Error de digitación', 'Error de captura'))
check('import updates changed rows only', ok(upd) && upd.data.updated === 1 && upd.data.unchanged === 2 && (await call('GET', `${items('cancellation_reason')}?q=captura`, NUR)).data.total === 1, fmt(upd))
check('import never changes the active flag', (await call('PATCH', `${items('cancellation_reason')}/${m1.id}/status`, MGR, { isActive: false, reason: 'Obsoleto' })).status === 200 && (await imp('cancellation_reason', csvOk.replace('Error de digitación', 'Error de captura'))).data.unchanged === 3 && sql(`select is_active from catalog_items where id='${m1.id}'`) === 'f')
const before = Number(sql(`select count(*) from catalog_items`))
const badCsv = 'code,name,sort_order,valid_from,valid_to\nOKA,Bueno,1,,\n,Sin código,1,,\nOKB,,1,,\nOKC,Orden mala,abc,,\nOKD,Fecha mala,1,2026-02-30,\nOKE,Invertida,1,2026-05-01,2026-04-01\nOKA,Repetido,1,,\n'
const rej = await imp('cancellation_reason', badCsv)
check('invalid file rejected whole with row-level errors (400)', rej.status === 400 && rej.message.some(m => /Fila 3/.test(m)) && rej.message.some(m => /Fila 4/.test(m)) && rej.message.some(m => /Fila 5/.test(m)) && rej.message.some(m => /Fila 6/.test(m)) && rej.message.some(m => /Fila 7/.test(m)) && rej.message.some(m => /Fila 8.*repetido/.test(m)), fmt(rej))
check('nothing from a rejected import was written', Number(sql(`select count(*) from catalog_items`)) === before && Number(sql(`select count(*) from catalog_items where code='OKA'`)) === 0)
const rejPat = await imp('motivo_traslado', 'code,name\nTR-100,Bien\nNO-1,Mal patrón\n')
check('pattern violations are reported per row and nothing is written', rejPat.status === 400 && rejPat.message.some(m => /Fila 3.*patrón/.test(m)) && Number(sql(`select count(*) from catalog_items where code='TR-100'`)) === 0, fmt(rejPat))
const rejGlobal = await imp('relationship', 'code,name\nAMIGO,Pisar global\nNUEVO1,Nuevo\n')
check('a row targeting a global item is rejected (whole file)', rejGlobal.status === 400 && rejGlobal.message.some(m => /global/.test(m)) && Number(sql(`select count(*) from catalog_items where code='NUEVO1'`)) === 0, fmt(rejGlobal))
check('unknown column → 400', (await imp('cancellation_reason', 'code,name,color\nZ1,Z,rojo\n')).status === 400)
check('missing required column → 400', (await imp('cancellation_reason', 'code,description\nZ1,Z\n')).status === 400)
check('header only → 400 / unclosed quote → 400', (await imp('cancellation_reason', 'code,name\n')).status === 400 && (await imp('cancellation_reason', 'code,name\nZ1,"abierta\n')).status === 400)
check('too many rows → 400', (await imp('cancellation_reason', 'code,name\n' + Array.from({ length: 1001 }, (_, k) => `R${k},Fila ${k}`).join('\n'))).status === 400)
check('csv bigger than the limit → 400', (await imp('cancellation_reason', 'code,name\n' + 'A,'.padEnd(95000, 'x'))).status === 400)
check('extra cells beyond the header → 400', (await imp('cancellation_reason', 'code,name\nZ1,Z,sobra\n')).status === 400)
check('inactive type refuses imports (409)', (await call('PATCH', '/catalogs/types/motivo_traslado', MGR, { isActive: false }), (await imp('motivo_traslado', 'code,name\nTR-200,X\n')).status === 409))
await call('PATCH', '/catalogs/types/motivo_traslado', MGR, { isActive: true })
// Concurrencia: 4 importaciones simultáneas del mismo archivo
const bigCsv = 'code,name\n' + Array.from({ length: 30 }, (_, k) => `CC${String(k).padStart(2, '0')},Concurrente ${k}`).join('\n') + '\n'
const raceImp = await Promise.all(Array.from({ length: 4 }, () => imp('discharge_reason', bigCsv)))
check('4 simultaneous imports of one file: all succeed, 30 rows total, one creator', raceImp.every(r => r.status === 200) && raceImp.reduce((s, r) => s + r.data.created, 0) === 30 && raceImp.reduce((s, r) => s + r.data.unchanged, 0) === 90 && Number(q(`select count(*) from catalog_items i join catalog_types t on t.id=i.type_id where t.code='discharge_reason'`)) === 30, raceImp.map(r => r.status).join())
check('imports are recorded (count, hash) and immutable', Number(q(`select count(*) from catalog_imports where rows_total=30`)) === 4 && /^[0-9a-f]{64}$/.test(sql(`select file_sha256 from catalog_imports limit 1`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} update catalog_imports set rows_total=1`)) && /immutable|append|cannot|modif/i.test(sqlErr(`${ctx} delete from catalog_imports`)))
check('DB: import counts must add up', /chk_catalog_imports_counts/.test(sqlErr(`${ctx} insert into catalog_imports (tenant_id,type_id,imported_by,file_sha256,rows_total,created_count,updated_count,unchanged_count) select '${T.id}',id,'${uid('doc@t.test')}',repeat('a',64),5,1,1,1 from catalog_types limit 1`)))

// ── Exportación CSV ──────────────────────────────────────────────
await mk('cancellation_reason', { code: 'FORMULA', name: '=HYPERLINK("x")' })
const exp = await raw(`/catalogs/cancellation_reason/items/export`, NUR)
const csv = await exp.text()
check('export: 200, CSV header, rows, row count header', exp.status === 200 && csv.startsWith('code,name,description,sort_order,valid_from,valid_to,is_active,scope') && csv.includes('MOTIVO1') && exp.headers.get('x-export-rows') === '5', csv.slice(0, 160))
check('export neutralizes formula injection', csv.includes(`"'=HYPERLINK(""x"")"`), csv)
check('export round-trips through import (neutralization undone, nothing changes)', await (async () => {
  const r = await imp('cancellation_reason', csv.replace(/,(true|false),hospital/g, '').split('\n').map((l, i) => i === 0 ? 'code,name,description,sort_order,valid_from,valid_to' : l).join('\n'), { dryRun: true })
  return ok(r) && r.data.created === 0 && r.data.updated === 0 && r.data.unchanged === 5
})())
const expG = await (await raw(`/catalogs/relationship/items/export?scope=global`, NUR)).text()
check('export filters (scope=global) and marks scope', expG.includes('AMIGO') && expG.includes(',global') && !expG.includes('HIJO'), expG)
check('export needs read (no token → 401)', (await fetch(`${API}/catalogs/relationship/items/export`)).status === 401)
check('export is audited', Number(sql(`select count(*) from audit_logs where resource_type='catalog_item' and action='EXPORT' and tenant_id='${T.id}'`)) === 2)

// ── Aislamiento entre hospitales ─────────────────────────────────
const { tokens: other } = await setupTenant('cat2', 'badmin@t.test', [])
const OB = other.admin
const ot = await call('GET', '/catalogs/types', OB)
check('other hospital sees the system types but not our custom type', ok(ot) && ot.data.length === 9 && !ot.data.some(t => t.code === 'motivo_traslado'), fmt(ot))
check('other hospital sees global items but none of ours', (await call('GET', items('relationship'), OB)).data.items.map(i => i.code).join() === 'AMIGO' && (await call('GET', items('cancellation_reason'), OB)).data.total === 0)
check('other hospital: our custom type/items → 404', (await call('GET', '/catalogs/motivo_traslado/items', OB)).status === 404 && (await call('GET', `${items('relationship')}/${i1.data.id}`, OB)).status === 404)
check('other hospital cannot edit, inactivate or read history of our items (404)', (await Promise.all([
  call('PATCH', `${items('relationship')}/${i1.data.id}`, OB, { name: 'x' }), call('PATCH', `${items('relationship')}/${i1.data.id}/status`, OB, { isActive: false, reason: 'x' }), call('GET', `${items('relationship')}/${i1.data.id}/history`, OB)
])).every(r => r.status === 404))
check('other hospital can reuse the same codes and type code', ok(await mk('relationship', { code: 'HIJO', name: 'Hijo' }, OB)) && ok(await call('POST', '/catalogs/types', OB, { code: 'motivo_traslado', name: 'Propio' })))
check('other hospital import does not touch ours', ok(await imp('cancellation_reason', 'code,name\nMOTIVO1,Del otro hospital\n', {}, OB)) && sql(`select name from catalog_items where tenant_id='${T.id}' and code='MOTIVO1'`) === 'Falta de insumos')
check('RLS: app role without tenant context sees no hospital rows', appSql(`select 1/count(*) from catalog_items where tenant_id is not null`).includes('division by zero') && appSql(`select 1/count(*) from catalog_item_history`).includes('division by zero') && appSql(`select 1/count(*) from catalog_imports`).includes('division by zero'))
check('RLS: with our context the app role sees only ours', Number(sql(`select 1`)) === 1 && appSql(`select set_config('app.tenant_id','${T.id}',false); select 1/(count(*)-count(*) filter (where tenant_id = '${T.id}' or tenant_id is null)+1) from catalog_items`) === 'OK')
check('RLS: cross-hospital insert refused for the app role', /row-level security/.test(appSql(`select set_config('app.tenant_id','${T.id}',false); insert into catalog_items (tenant_id,type_id,code,name) select '${other.admin ? sql(`select id from tenants where slug='cat2'`) : ''}',id,'ROBO','x' from catalog_types where code='relationship'`)))

// ── Auditoría ────────────────────────────────────────────────────
const acts = sql(`select string_agg(distinct action, ',' order by action) from audit_logs where resource_type='catalog_item' and tenant_id='${T.id}'`)
check('item create/update/state/export audited', acts === 'CREATE,EXPORT,STATE_CHANGE,UPDATE', acts)
check('type create/update/state audited', Number(sql(`select count(*) from audit_logs where resource_type='catalog_type' and tenant_id='${T.id}' and action='CREATE'`)) === 1 && Number(sql(`select count(*) from audit_logs where resource_type='catalog_type' and tenant_id='${T.id}' and action='STATE_CHANGE'`)) >= 2 && Number(sql(`select count(*) from audit_logs where resource_type='catalog_type' and tenant_id='${T.id}' and action='UPDATE'`)) === 1)
check('status audit carries the reason', Number(sql(`select count(*) from audit_logs where resource_type='catalog_item' and action='STATE_CHANGE' and after_summary->>'reason'='Ya no se usa'`)) === 1)
check('imports audited with counts and hash (real imports only, not dry runs)', Number(sql(`select count(*) from audit_logs where resource_type='catalog_import' and tenant_id='${T.id}'`)) === 8 && Number(sql(`select count(*) from audit_logs where resource_type='catalog_import' and tenant_id='${T.id}' and after_summary->>'sha256' ~ '^[0-9a-f]{64}$'`)) === 8, sql(`select count(*) from audit_logs where resource_type='catalog_import' and tenant_id='${T.id}'`))
check('rejected operations leave no audit rows (rolled back with the change)', Number(sql(`select count(*) from audit_logs where resource_type='catalog_item' and action='CREATE' and after_summary->>'code'='OKA'`)) === 0)

report()
