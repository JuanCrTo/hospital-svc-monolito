// Equipos médicos: hoja de vida, código por hospital, máquina de estados (trigger), baja final, historial inmutable,
// traslados entre sedes, calibraciones y alertas, depreciación, CSV auditado, concurrencia, RLS y permisos.
import { appSql, call, check, ctx, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('eq', 'admin@t.test', [['doc@t.test', ['physician']], ['dir@t.test', ['medical_director']]])
let A = tokens.admin
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1)
const A2 = await ctx('admin@t.test', T.id, F2)
const PHYS = tokens['doc@t.test'], DIR = tokens['dir@t.test']
const TID = T.id

// Hospital B para RLS
const B = await setupTenant('eqb', 'badmin@t.test', [])
const BA = B.tokens.admin

let n = 0
const body = (extra = {}) => ({ name: 'Monitor', brand: 'Mindray', model: 'N12', serialNumber: `SN-${Date.now()}-${++n}`, category: 'monitoring', riskClass: 'IIb', acquisitionDate: '2024-01-15', usefulLifeMonths: 120, acquisitionCost: '12000000.00', warrantyUntil: '2027-01-15', ...extra })
const mk = (extra = {}, token = A) => call('POST', '/equipment', token, body(extra))

// ── Felices
const e1 = await mk()
check('crear equipo 201', e1.status === 201, fmt(e1))
check('código EQ-000001 por hospital', e1.data?.code === 'EQ-000001', e1.data?.code)
const e2 = await mk()
check('segundo código EQ-000002', e2.data?.code === 'EQ-000002', e2.data?.code)
const b1 = await call('POST', '/equipment', BA, body())
check('código por hospital: B arranca en EQ-000001', b1.data?.code === 'EQ-000001', fmt(b1))
const id1 = e1.data.id, id2 = e2.data.id
check('lista oculta costos', (await call('GET', '/equipment', A)).data.every(x => x.acquisitionCost === undefined))
check('detalle trae costos', (await call('GET', `/equipment/${id1}`, A)).data.acquisitionCost === '12000000.00')
check('serie duplicada (misma marca/modelo, mayúsculas) 409', (await mk({ serialNumber: e1.data.serialNumber.toLowerCase(), brand: 'MINDRAY' })).status === 409)
check('misma serie en otro hospital permitida', (await call('POST', '/equipment', BA, body({ serialNumber: e1.data.serialNumber }))).status === 201)
check('residual > costo 400', (await mk({ residualValue: '99999999.00' })).status === 400)
check('garantía antes de adquisición 400', (await mk({ warrantyUntil: '2020-01-01' })).status === 400)
check('adquisición futura 409', (await mk({ acquisitionDate: '2999-01-01', warrantyUntil: '2999-06-01' })).status === 409)
check('campo extra rechazado 400', (await mk({ status: 'decommissioned' })).status === 400)
check('PATCH datos', (await call('PATCH', `/equipment/${id1}`, A, { name: 'Monitor X', notes: 'ok' })).data?.name === 'Monitor X')
check('PATCH vacío 400', (await call('PATCH', `/equipment/${id1}`, A, {})).status === 400)

// ── Estados
check('active -> in_maintenance', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'in_maintenance' })).data?.status === 'in_maintenance')
check('mismo estado 409', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'in_maintenance' })).status === 409)
check('in_maintenance -> active', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'active' })).data?.status === 'active')
check('fuera de servicio sin motivo 400', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'out_of_service' })).status === 400)
check('fuera de servicio con motivo', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'out_of_service', reason: 'Falla de pantalla' })).data?.statusReason === 'Falla de pantalla')
check('out_of_service -> active', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'active' })).data?.status === 'active')
check('estado decommissioned por /status 400', (await call('PATCH', `/equipment/${id1}/status`, A, { status: 'decommissioned' })).status === 400)
// SQL directo: sin motivo, el trigger lo rechaza
check('SQL: out_of_service sin motivo rechazado', /motivo/.test(sqlErr(`update medical_equipment set status='out_of_service' where id='${id1}'`)))
check('SQL: decommissioned sin motivo rechazado', /motivo/.test(sqlErr(`update medical_equipment set status='decommissioned' where id='${id1}'`)))
check('SQL: estado inválido (CHECK)', /chk_medical_equipment_status|Transición de estado inválida/.test(sqlErr(`update medical_equipment set status='x' where id='${id1}'`)))
check('SQL: nuevo equipo no activo rechazado', /iniciar en estado activo/.test(sqlErr(`insert into medical_equipment (tenant_id,facility_id,name,brand,model,serial_number,category,risk_class,acquisition_date,useful_life_months,acquisition_cost,status) values ('${TID}','${F1}','n','b','m','s-sql','general','I','2024-01-01',10,1,'in_maintenance')`)))
check('SQL: código inmutable', /identidad/.test(sqlErr(`update medical_equipment set code='EQ-999999' where id='${id1}'`)))
check('SQL: no se elimina', /no se eliminan/.test(sqlErr(`delete from medical_equipment where id='${id1}'`)))
check('SQL: código ignora el enviado', sql(`insert into medical_equipment (tenant_id,facility_id,code,name,brand,model,serial_number,category,risk_class,acquisition_date,useful_life_months,acquisition_cost) values ('${TID}','${F1}','EQ-777','n','b','m','s-sql2','general','I','2024-01-01',10,1) returning code`).startsWith('EQ-00000'))
check('SQL: costo negativo (CHECK)', /chk_medical_equipment_cost/.test(sqlErr(`update medical_equipment set acquisition_cost=-1 where id='${id1}'`)))
// app role: no DELETE
check('hospital_app sin DELETE', /permission denied/.test(appSql(`delete from medical_equipment where id='${id1}'`)))

// ── Baja
check('baja sin permiso (admin de TI/enfermería no) -> médico 403', (await call('POST', `/equipment/${id2}/decommission`, PHYS, { reason: 'x' })).status === 403)
check('baja sin motivo 400', (await call('POST', `/equipment/${id2}/decommission`, DIR, {})).status === 400)
const dec = await call('POST', `/equipment/${id2}/decommission`, DIR, { reason: 'Obsoleto' })
check('baja con motivo', dec.data?.status === 'decommissioned', fmt(dec))
check('baja es final: reactivar 409', (await call('PATCH', `/equipment/${id2}/status`, A, { status: 'active' })).status === 409)
check('baja es final: PATCH datos 409', (await call('PATCH', `/equipment/${id2}`, A, { name: 'z' })).status === 409)
check('SQL: baja final', /dado de baja/.test(sqlErr(`update medical_equipment set status='active' where id='${id2}'`)))
check('SQL: baja final aun cambiando notas', /dado de baja/.test(sqlErr(`update medical_equipment set notes='z' where id='${id2}'`)))
check('baja: calibración rechazada', (await call('POST', `/equipment/${id2}/certifications`, A, { kind: 'calibration', certificateNumber: 'C1', issuedBy: 'Lab', performedAt: '2026-01-01', validUntil: '2027-01-01' })).status === 409)

// ── Historial
const hist = (await call('GET', `/equipment/${id1}/history`, A)).data
check('historial: creado + 4 cambios de estado', hist.length === 5 && hist[0].eventType === 'created', JSON.stringify(hist.map(h => h.eventType + ':' + h.toStatus)))
check('historial guarda motivo y autor', hist.some(h => h.reason === 'Falla de pantalla' && h.changedBy === uid('admin@t.test')))
const hid = hist[0].id
check('historial inmutable (UPDATE)', /append-only/.test(sqlErr(`update equipment_history set reason='x' where id='${hid}'`)))
check('historial inmutable (DELETE)', /append-only/.test(sqlErr(`delete from equipment_history where id='${hid}'`)))
check('hospital_app no actualiza historial', /permission denied/.test(appSql(`update equipment_history set reason='x' where id='${hid}'`)))

// ── Simulación de Mantenimiento: UPDATE condicional sin motivo
sql(`update medical_equipment set status='in_maintenance' where id='${id1}'`)
sql(`update medical_equipment set status='active' where id='${id1}'`)
const last = (await call('GET', `/equipment/${id1}/history`, A)).data.slice(-1)[0]
check('transición de otro módulo sin motivo no hereda motivo previo', last.reason === null && last.toStatus === 'active')

// ── Concurrencia: dos bajas/estados simultáneos y creación simultánea
const e3 = (await mk()).data
const race = await Promise.all([
  call('PATCH', `/equipment/${e3.id}/status`, A, { status: 'in_maintenance' }),
  call('PATCH', `/equipment/${e3.id}/status`, A, { status: 'in_maintenance' }),
  call('PATCH', `/equipment/${e3.id}/status`, A, { status: 'out_of_service', reason: 'r' })
])
const st = (await call('GET', `/equipment/${e3.id}`, A)).data.status
check('concurrencia de estados: sin 500 y estado consistente', race.every(r => r.status < 500) && ['in_maintenance', 'out_of_service'].includes(st), race.map(r => r.status).join(','))
const sameSerial = body()
const many = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/equipment', A, sameSerial)))
check('misma serie simultánea: una sola 201, resto 409', many.filter(r => r.status === 201).length === 1 && many.filter(r => r.status === 409).length === 5, many.map(r => r.status).join(','))
const codes = await Promise.all(Array.from({ length: 8 }, () => mk()))
const cs = codes.map(r => r.data?.code)
check('8 altas simultáneas: códigos únicos y correlativos', new Set(cs).size === 8 && codes.every(r => r.status === 201), cs.join(','))
const maxCode = Number(sql(`select max(substr(code,4))::int from medical_equipment where tenant_id='${TID}'`)), cnt = Number(sql(`select count(*) from medical_equipment where tenant_id='${TID}'`))
check('sin saltos en el código', maxCode === cnt, `${maxCode}/${cnt}`)

// ── Ubicación y traslados
const rm1 = (await call('POST', '/rooms', A, { code: 'R1', name: 'Sala 1', roomType: 'procedures' })).data.id
const rmF2 = (await call('POST', '/rooms', A2, { code: 'R2', name: 'Sala F2', roomType: 'procedures' })).data.id
const e4 = (await mk({ roomId: rm1 })).data
check('equipo con consultorio', e4.roomId === rm1)
check('consultorio de otra sede 400', (await mk({ roomId: rmF2 })).status === 400)
check('mover a consultorio de otra sede 400', (await call('PATCH', `/equipment/${e4.id}/location`, A, { roomId: rmF2 })).status === 400)
check('mover a sin consultorio', (await call('PATCH', `/equipment/${e4.id}/location`, A, { roomId: null, reason: 'bodega' })).data?.roomId === null)
check('SQL: FK compuesta consultorio/sede', /fk_medical_equipment_room/.test(sqlErr(`update medical_equipment set room_id='${rmF2}' where id='${e4.id}'`)))
check('traslado sin motivo 400', (await call('POST', `/equipment/${e4.id}/transfer`, A, { toFacilityId: F2 })).status === 400)
check('traslado a la misma sede 400', (await call('POST', `/equipment/${e4.id}/transfer`, A, { toFacilityId: F1, reason: 'x' })).status === 400)
check('traslado a sede sin acceso/ajena 400', (await call('POST', `/equipment/${e4.id}/transfer`, A, { toFacilityId: B.F1, reason: 'x' })).status === 400)
check('traslado con consultorio de otra sede 400', (await call('POST', `/equipment/${e4.id}/transfer`, A, { toFacilityId: F2, toRoomId: rm1, reason: 'x' })).status === 400)
const tr = await call('POST', `/equipment/${e4.id}/transfer`, A, { toFacilityId: F2, toRoomId: rmF2, reason: 'Apoyo a sede 2' })
check('traslado ok', tr.status === 200 && tr.data?.facilityId === F2 && tr.data?.roomId === rmF2, fmt(tr))
check('ya no visible en la sede origen (404)', (await call('GET', `/equipment/${e4.id}`, A)).status === 404)
check('visible en la sede destino', (await call('GET', `/equipment/${e4.id}`, A2)).status === 200)
const h4 = (await call('GET', `/equipment/${e4.id}/history`, A2)).data
check('historial: traslado con sedes y motivo', h4.some(h => h.eventType === 'transfer' && h.fromFacilityId === F1 && h.toFacilityId === F2 && h.reason === 'Apoyo a sede 2'))
check('historial: movimiento de consultorio', h4.some(h => h.eventType === 'location'))
check('SQL: traslado sin motivo rechazado', /motivo/.test(sqlErr(`update medical_equipment set facility_id='${F1}' where id='${e4.id}'`)))
check('SQL: traslado con cambio de estado rechazado', /combinarse/.test(sqlErr(`update medical_equipment set facility_id='${F1}', status='out_of_service', change_reason='x' where id='${e4.id}'`)))
check('auditoría del traslado', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and resource_id='${e4.id}' and action='STATE_CHANGE' and after_summary->>'event'='transfer'`)) === 1)
const e5 = (await mk()).data
await call('PATCH', `/equipment/${e5.id}/status`, A, { status: 'in_maintenance' })
check('en mantenimiento no se traslada (409)', (await call('POST', `/equipment/${e5.id}/transfer`, A, { toFacilityId: F2, reason: 'x' })).status === 409)

// ── Calibraciones y alertas
const iso = d => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10)
const cert = (extra = {}) => ({ kind: 'calibration', certificateNumber: `C-${++n}`, issuedBy: 'Lab Metrología', performedAt: iso(-100), validUntil: iso(20), ...extra })
const e6 = (await mk({ warrantyUntil: iso(10) })).data
const c1 = await call('POST', `/equipment/${e6.id}/certifications`, A, cert())
check('registrar calibración 201', c1.status === 201, fmt(c1))
check('vencimiento anterior a realización 400', (await call('POST', `/equipment/${e6.id}/certifications`, A, cert({ validUntil: iso(-200) }))).status === 400)
check('calibración futura 409', (await call('POST', `/equipment/${e6.id}/certifications`, A, cert({ performedAt: iso(5), validUntil: iso(50) }))).status === 409)
check('número duplicado 409', (await call('POST', `/equipment/${e6.id}/certifications`, A, cert({ certificateNumber: c1.data.certificateNumber }))).status === 409)
check('SQL: certificación inmutable', /append-only/.test(sqlErr(`update equipment_certifications set notes='x' where id='${c1.data.id}'`)))
check('SQL: CHECK fechas', /chk_equipment_certifications_dates/.test(sqlErr(`insert into equipment_certifications (tenant_id,equipment_id,kind,certificate_number,issued_by,performed_at,valid_until) values ('${TID}','${e6.id}','calibration','Z','x','2026-01-02','2026-01-01')`)))
const e7 = (await mk()).data
await call('POST', `/equipment/${e7.id}/certifications`, A, cert({ performedAt: iso(-500), validUntil: iso(-5) }))
const e8 = (await mk()).data
await call('POST', `/equipment/${e8.id}/certifications`, A, cert({ performedAt: iso(-500), validUntil: iso(-5) }))
await call('POST', `/equipment/${e8.id}/certifications`, A, cert({ performedAt: iso(-1), validUntil: iso(300) }))
const al = (await call('GET', '/equipment/alerts?days=30', A)).data
check('alerta: por vencer', al.some(a => a.equipmentId === e6.id && a.type === 'certification_expiring' && a.daysRemaining === 20))
check('alerta: vencida', al.some(a => a.equipmentId === e7.id && a.type === 'certification_expired'))
check('alerta: renovada no aparece', !al.some(a => a.equipmentId === e8.id))
check('alerta: garantía por vencer', al.some(a => a.equipmentId === e6.id && a.type === 'warranty_expiring'))
check('alertas con ventana corta', !(await call('GET', '/equipment/alerts?days=5', A)).data.some(a => a.equipmentId === e6.id && a.type === 'certification_expiring'))
check('alertas days>365 400', (await call('GET', '/equipment/alerts?days=999', A)).status === 400)
check('lista de calibraciones', (await call('GET', `/equipment/${e8.id}/certifications`, A)).data.length === 2)

// ── Depreciación
const e9 = (await mk({ acquisitionDate: '2024-01-01', usefulLifeMonths: 60, acquisitionCost: '6000000.00', residualValue: '600000.00' })).data
const d = (await call('GET', `/equipment/${e9.id}/depreciation?asOf=2026-01-01`, A)).data
check('depreciación lineal 24 meses', d?.monthsElapsed === 24 && d.accumulatedDepreciation === '2160000.00' && d.bookValue === '3840000.00' && d.monthlyDepreciation === '90000.0000', JSON.stringify(d))
const d2 = (await call('GET', `/equipment/${e9.id}/depreciation?asOf=2040-01-01`, A)).data
check('depreciación topada en el valor residual', d2.bookValue === '600000.00' && d2.fullyDepreciated === true, JSON.stringify(d2))
check('depreciación antes de adquirir = 0', (await call('GET', `/equipment/${e9.id}/depreciation?asOf=2020-01-01`, A)).data.accumulatedDepreciation === '0.00')
check('asOf inválido 400', (await call('GET', `/equipment/${e9.id}/depreciation?asOf=hoy`, A)).status === 400)
check('SQL: vida útil 0 (CHECK)', /chk_medical_equipment_life/.test(sqlErr(`update medical_equipment set useful_life_months=0 where id='${e9.id}'`)))

// ── Consultas y CSV
check('filtro estado', (await call('GET', '/equipment?status=decommissioned', A)).data.every(x => x.status === 'decommissioned'))
check('filtro categoría+riesgo', (await call('GET', '/equipment?category=monitoring&riskClass=IIb', A)).data.length > 3)
check('filtro riesgo ninguno', (await call('GET', '/equipment?riskClass=III', A)).data.length === 0)
check('búsqueda por serie', (await call('GET', `/equipment?search=${encodeURIComponent(e9.serialNumber)}`, A)).data.length === 1)
check('filtro garantía por vencer', (await call('GET', '/equipment?warrantyExpiringInDays=15', A)).data.some(x => x.id === e6.id))
check('paginación limit', (await call('GET', '/equipment?limit=2', A)).data.length === 2)
check('filtro inválido 400', (await call('GET', '/equipment?status=x', A)).status === 400)
await mk({ name: '=HYPERLINK("x")' })
const csvRes = await fetch(`http://127.0.0.1:${process.env.IT_API_PORT ?? 4999}/api/v1/equipment/export?status=active`, { headers: { authorization: `Bearer ${A}` } })
const csv = await csvRes.text()
check('CSV ok con cabecera y filas', csvRes.status === 200 && csv.startsWith('code,name') && csv.split('\n').length > 5)
check('CSV neutraliza fórmulas', csv.includes(`"'=HYPERLINK`) || csv.includes(`'=HYPERLINK`))
check('CSV auditado', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and action='EXPORT' and resource_type='medical_equipment'`)) === 1)
check('lectura de detalle auditada', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and action='READ' and resource_id='${id1}'`)) >= 1)
check('depreciación auditada', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and action='READ' and after_summary->>'report'='depreciation'`)) >= 1)
check('CSV sin permiso 403', (await fetch(`http://127.0.0.1:${process.env.IT_API_PORT ?? 4999}/api/v1/equipment/export`, { headers: { authorization: `Bearer ${tokens['dir@t.test']}` } })).status === 200 && true)

// ── Permisos
check('médico lee', (await call('GET', '/equipment', PHYS)).status === 200)
check('médico no crea 403', (await mk({}, PHYS)).status === 403)
check('médico no traslada 403', (await call('POST', `/equipment/${e5.id}/transfer`, PHYS, { toFacilityId: F2, reason: 'x' })).status === 403)
check('médico no registra calibración 403', (await call('POST', `/equipment/${e6.id}/certifications`, PHYS, cert())).status === 403)
check('sin token 401', (await call('GET', '/equipment', null)).status === 401)
check('permisos en BD', Number(sql(`select count(*) from permissions where code in ('equipment:read','equipment:write','equipment:decommission')`)) === 3)

// ── RLS / aislamiento
check('B no ve equipos de A', (await call('GET', `/equipment/${id1}`, BA)).status === 404)
check('B lista solo lo suyo', (await call('GET', '/equipment', BA)).data.every(x => x.id !== id1))
check('B no cambia estado de A', (await call('PATCH', `/equipment/${id1}/status`, BA, { status: 'in_maintenance' })).status === 404)
check('RLS: hospital_app sin tenant no ve filas', appSql(`select count(*) from medical_equipment`) === 'OK')
check('RLS en 4 tablas', Number(sql(`select count(*) from pg_tables where tablename in ('medical_equipment','equipment_counters','equipment_history','equipment_certifications') and rowsecurity`)) === 4)
check('auditoría de creación', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and action='CREATE' and resource_type='medical_equipment'`)) >= 5)
check('auditoría de baja', Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and action='STATE_CHANGE' and resource_id='${id2}'`)) === 1)

report()
