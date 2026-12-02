// Configuración de servicios: servicios por sede, horarios sin solapes, banderas de módulo por hospital/sede,
// historiales inmutables, resolución efectiva, concurrencia, RLS, permisos y auditoría.
import { appSql, call, check, ctx, fmt, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, F1, tokens } = await setupTenant('svc', 'admin@t.test', [['doc@t.test', ['physician']], ['dir@t.test', ['medical_director']], ['auditor@t.test', ['quality_auditor']]])
let A = tokens.admin
const F2 = (await call('POST', '/iam/facilities', A, { name: 'F2', code: 'F2' })).data.id
const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === 'admin@t.test').id
await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F2 })
A = await ctx('admin@t.test', T.id, F1)
const A2 = await ctx('admin@t.test', T.id, F2)
const PHYS = tokens['doc@t.test'], DIR = tokens['dir@t.test'], AUD = tokens['auditor@t.test']
const TID = T.id
const B = await setupTenant('svcb', 'badmin@t.test', [])
const BA = B.tokens.admin

const S = '/service-config/services'
const mk = (extra = {}, token = A) => call('POST', S, token, { serviceType: 'outpatient', name: 'Consulta externa', ...extra })

// ── Servicios: felices y validación
const s1 = await mk({ repsCode: '110010123401', capacity: 20, requiresAuthorization: true, platformModule: 'appointments', schedule: [{ weekday: 1, opensAt: '07:00', closesAt: '12:00' }, { weekday: 1, opensAt: '13:00', closesAt: '17:00' }] })
check('crear servicio 201', s1.status === 201, fmt(s1))
check('horario devuelto ordenado HH:MM', s1.data?.schedule?.length === 2 && s1.data.schedule[0].opensAt === '07:00', JSON.stringify(s1.data?.schedule))
const id1 = s1.data.id
check('nombre duplicado (sin mayúsculas) 409', (await mk({ name: 'CONSULTA EXTERNA' })).status === 409)
check('REPS duplicado en la sede 409', (await mk({ name: 'Urgencias', serviceType: 'emergency', repsCode: '110010123401' })).status === 409)
const s2 = await mk({ name: 'Urgencias', serviceType: 'emergency' })
check('segundo servicio 201', s2.status === 201, fmt(s2))
const id2 = s2.data.id
check('mismo nombre en otra sede permitido', (await mk({}, A2)).status === 201)
check('mismo nombre en otro hospital permitido', (await mk({}, BA)).status === 201)
check('tipo inválido 400', (await mk({ name: 'x', serviceType: 'magia' })).status === 400)
check('módulo inválido 400', (await mk({ name: 'y', platformModule: 'nada' })).status === 400)
check('capacidad negativa 400', (await mk({ name: 'z', capacity: -1 })).status === 400)
check('REPS con formato inválido 400', (await mk({ name: 'w', repsCode: 'a b' })).status === 400)
check('campo extra rechazado 400', (await mk({ name: 'v', status: 'inactive' })).status === 400)
check('horario con apertura >= cierre 400', (await mk({ name: 'u', schedule: [{ weekday: 2, opensAt: '10:00', closesAt: '10:00' }] })).status === 400)
check('hora con formato inválido 400', (await mk({ name: 't', schedule: [{ weekday: 2, opensAt: '25:00', closesAt: '26:00' }] })).status === 400)
check('horario solapado al crear 409 y no deja servicio a medias', (await mk({ name: 'r', schedule: [{ weekday: 2, opensAt: '08:00', closesAt: '12:00' }, { weekday: 2, opensAt: '11:00', closesAt: '14:00' }] })).status === 409
  && Number(sql(`select count(*) from hospital_services where tenant_id='${TID}' and name='r'`)) === 0)
check('lista de la sede', (await call('GET', S, A)).data.length === 2)
check('lista no mezcla sedes', (await call('GET', S, A2)).data.length === 1)
check('filtro por tipo', (await call('GET', `${S}?serviceType=emergency`, A)).data.length === 1)
check('filtro por búsqueda REPS', (await call('GET', `${S}?search=1100101`, A)).data.length === 1)
check('PATCH datos', (await call('PATCH', `${S}/${id1}`, A, { capacity: 25, notes: 'Ampliada', reason: 'Nuevo consultorio' })).data?.capacity === 25)
check('PATCH nullable (quita REPS)', (await call('PATCH', `${S}/${id1}`, A, { repsCode: null })).data?.repsCode === null)
check('PATCH vacío 400', (await call('PATCH', `${S}/${id1}`, A, {})).status === 400)
check('PATCH nombre duplicado 409', (await call('PATCH', `${S}/${id1}`, A, { name: 'urgencias' })).status === 409)
check('detalle de otra sede 404', (await call('GET', `${S}/${id1}`, A2)).status === 404)

// ── Horario
const put = (id, slots, token = A) => call('PUT', `${S}/${id}/schedule`, token, { slots })
const sch = await put(id1, [{ weekday: 0, opensAt: '08:00', closesAt: '12:00' }, { weekday: 6, opensAt: '08:00', closesAt: '12:00' }])
check('PUT horario reemplaza todo', sch.status === 200 && sch.data?.schedule?.length === 2, fmt(sch))
check('PUT horario solapado 409', (await put(id1, [{ weekday: 3, opensAt: '08:00', closesAt: '12:00' }, { weekday: 3, opensAt: '11:59', closesAt: '14:00' }])).status === 409)
check('PUT fallido no pierde el horario previo (atómico)', (await call('GET', `${S}/${id1}`, A)).data.schedule.length === 2)
check('franjas contiguas permitidas', (await put(id1, [{ weekday: 3, opensAt: '08:00', closesAt: '12:00' }, { weekday: 3, opensAt: '12:00', closesAt: '16:00' }])).status === 200)
check('mismo horario en días distintos permitido', (await put(id1, [{ weekday: 4, opensAt: '08:00', closesAt: '12:00' }, { weekday: 5, opensAt: '08:00', closesAt: '12:00' }])).status === 200)
check('PUT lista vacía limpia el horario', (await put(id2, [])).data?.schedule?.length === 0)
check('día fuera de rango 400', (await put(id1, [{ weekday: 7, opensAt: '08:00', closesAt: '12:00' }])).status === 400)
check('SQL: franja solapada rechazada por EXCLUDE', /ex_hospital_service_schedules_overlap/.test(sqlErr(`select set_config('app.tenant_id','${TID}',false); insert into hospital_service_schedules (tenant_id,service_id,weekday,opens_at,closes_at) values ('${TID}','${id1}',4,'09:00','10:00')`)))
check('SQL: apertura >= cierre (CHECK)', /chk_hospital_service_schedules_range/.test(sqlErr(`insert into hospital_service_schedules (tenant_id,service_id,weekday,opens_at,closes_at) values ('${TID}','${id1}',1,'10:00','09:00')`)))
check('SQL: día 9 (CHECK)', /chk_hospital_service_schedules_weekday/.test(sqlErr(`insert into hospital_service_schedules (tenant_id,service_id,weekday,opens_at,closes_at) values ('${TID}','${id1}',9,'09:00','10:00')`)))

// ── Estado
check('inactivar sin motivo 400', (await call('PATCH', `${S}/${id2}/status`, A, { status: 'inactive' })).status === 400)
const off = await call('PATCH', `${S}/${id2}/status`, A, { status: 'inactive', reason: 'Remodelación' })
check('inactivar con motivo', off.data?.status === 'inactive' && off.data?.statusReason === 'Remodelación', fmt(off))
check('inactivar de nuevo 409', (await call('PATCH', `${S}/${id2}/status`, A, { status: 'inactive', reason: 'x' })).status === 409)
check('servicio inactivo: PATCH 409', (await call('PATCH', `${S}/${id2}`, A, { capacity: 3 })).status === 409)
check('servicio inactivo: horario 409', (await put(id2, [{ weekday: 1, opensAt: '08:00', closesAt: '09:00' }])).status === 409)
check('reactivar', (await call('PATCH', `${S}/${id2}/status`, A, { status: 'active' })).data?.status === 'active')
check('estado inválido 400', (await call('PATCH', `${S}/${id2}/status`, A, { status: 'borrado' })).status === 400)
check('SQL: inactivar sin motivo rechazado', /motivo/.test(sqlErr(`update hospital_services set status='inactive' where id='${id2}'`)))
check('SQL: servicio no se elimina', /no se eliminan/.test(sqlErr(`delete from hospital_services where id='${id2}'`)))
check('SQL: sede inmutable', /no pueden cambiar/.test(sqlErr(`update hospital_services set facility_id='${F2}' where id='${id2}'`)))
check('SQL: tipo inválido (CHECK)', /chk_hospital_services_type/.test(sqlErr(`update hospital_services set service_type='x' where id='${id2}'`)))
check('SQL: capacidad negativa (CHECK)', /chk_hospital_services_capacity/.test(sqlErr(`update hospital_services set capacity=-5 where id='${id2}'`)))
check('SQL: nuevo servicio inactivo rechazado', /iniciar activo/.test(sqlErr(`insert into hospital_services (tenant_id,facility_id,service_type,name,status,status_reason) values ('${TID}','${F1}','other','Sql','inactive','x')`)))
check('SQL: REPS único (índice)', /uq_hospital_services_reps/.test(sqlErr(`insert into hospital_services (tenant_id,facility_id,service_type,name,reps_code) values ('${TID}','${F1}','other','Sql2','abc-1'),('${TID}','${F1}','other','Sql3','ABC-1')`)))
check('hospital_app sin DELETE en servicios', /permission denied/.test(appSql(`delete from hospital_services where id='${id2}'`)))

// ── Historial de servicios
const hist = (await call('GET', `${S}/${id2}/history`, A)).data
check('historial: creado, inactivo, activo (+ horario)', hist.length === 4 && hist[0].eventType === 'created' && hist.filter(h => h.eventType === 'status').length === 2, JSON.stringify(hist.map(h => h.eventType)))
check('historial guarda motivo y autor', hist.some(h => h.reason === 'Remodelación' && h.changedBy === uid('admin@t.test')))
const h1 = (await call('GET', `${S}/${id1}/history`, A)).data
check('historial de PATCH queda como updated con motivo', h1.some(h => h.eventType === 'updated' && h.reason === 'Nuevo consultorio'))
check('historial inmutable (UPDATE)', /append-only|inmutable|no se puede/i.test(sqlErr(`update hospital_service_history set reason='x' where id='${hist[0].id}'`)))
check('historial inmutable (DELETE)', /append-only|inmutable|no se puede/i.test(sqlErr(`delete from hospital_service_history where id='${hist[0].id}'`)))
check('hospital_app sin UPDATE en historial', /permission denied/.test(appSql(`update hospital_service_history set reason='x'`)))

// ── Concurrencia en servicios
const dup = await Promise.all(Array.from({ length: 6 }, () => mk({ name: 'Concurrente', serviceType: 'pharmacy' })))
check('6 altas simultáneas del mismo nombre: 1 creada, 5 conflictos', dup.filter(r => r.status === 201).length === 1 && dup.filter(r => r.status === 409).length === 5, dup.map(r => r.status).join())
const cid = dup.find(r => r.status === 201).data.id
const racing = await Promise.all(Array.from({ length: 6 }, () => call('PATCH', `${S}/${cid}/status`, A, { status: 'inactive', reason: 'Carrera' })))
check('6 inactivaciones simultáneas: 1 gana, 5 conflictos', racing.filter(r => r.status === 200).length === 1 && racing.filter(r => r.status === 409).length === 5, racing.map(r => r.status).join())
check('un solo evento de estado en el historial', (await call('GET', `${S}/${cid}/history`, A)).data.filter(h => h.eventType === 'status').length === 1)

// ── Módulos
const M = '/service-config/modules'
const eff = async (token = A, q = '') => (await call('GET', `${M}/effective${q}`, token)).data
const find = (list, m) => list.find(x => x.module === m)
const e0 = await eff()
check('sin banderas: todos activos por defecto', e0.length === 20 && e0.every(x => x.enabled && x.source === 'default'), JSON.stringify(e0[0]))
check('effective de un solo módulo', (await eff(A, '?module=pharmacy')).length === 1)
check('módulo inválido en effective 400', (await call('GET', `${M}/effective?module=zzz`, A)).status === 400)
check('desactivar sin motivo 400', (await call('PUT', `${M}/pharmacy`, A, { scope: 'facility', enabled: false })).status === 400)
check('módulo desconocido 404', (await call('PUT', `${M}/nada`, A, { scope: 'facility', enabled: false, reason: 'x' })).status === 404)
check('scope inválido 400', (await call('PUT', `${M}/pharmacy`, A, { scope: 'sede', enabled: false, reason: 'x' })).status === 400)
const f1off = await call('PUT', `${M}/pharmacy`, A, { scope: 'facility', enabled: false, reason: 'Sin químico farmacéutico' })
check('desactivar en la sede', f1off.status === 200 && f1off.data?.enabled === false && f1off.data?.scope === 'facility', fmt(f1off))
check('efectivo F1: pharmacy apagada por sede', find(await eff(), 'pharmacy')?.enabled === false && find(await eff(), 'pharmacy')?.source === 'facility')
check('efectivo F2 no se afecta', find(await eff(A2), 'pharmacy')?.enabled === true)
check('efectivo de F2 consultado desde F1 (con acceso)', find(await eff(A, `?facilityId=${F2}`), 'pharmacy')?.enabled === true)
check('efectivo de sede ajena 404', (await call('GET', `${M}/effective?facilityId=${B.F1}`, A)).status === 404)
check('repetir el mismo estado 409', (await call('PUT', `${M}/pharmacy`, A, { scope: 'facility', enabled: false, reason: 'otra' })).status === 409)
const hoff = await call('PUT', `${M}/laboratory`, A, { scope: 'hospital', enabled: false, reason: 'Contrato vencido' })
check('desactivar en todo el hospital', hoff.data?.scope === 'hospital' && hoff.data?.facilityId === null, fmt(hoff))
check('hospital apagado domina en F1 y F2', find(await eff(), 'laboratory')?.source === 'hospital' && find(await eff(A2), 'laboratory')?.enabled === false)
check('no se reactiva desde la sede si el hospital lo apagó 409', (await call('PUT', `${M}/laboratory`, A, { scope: 'facility', enabled: true })).status === 409)
check('apagar la sede bajo hospital apagado es posible y no cambia el efecto', (await call('PUT', `${M}/laboratory`, A, { scope: 'facility', enabled: false, reason: 'Redundante' })).status === 200)
check('reactivar hospital (sin motivo)', (await call('PUT', `${M}/laboratory`, A, { scope: 'hospital', enabled: true })).data?.enabled === true)
check('tras reactivar el hospital, la bandera de sede decide', find(await eff(), 'laboratory')?.enabled === false && find(await eff(A2), 'laboratory')?.enabled === true)
check('lista de banderas de la sede (hospital + sede)', (await call('GET', M, A)).data.length === 3)
check('lista en F2 solo ve la del hospital', (await call('GET', M, A2)).data.length === 1)
const mh = (await call('GET', `${M}/history?module=laboratory`, A)).data
check('historial de módulo: 3 eventos de laboratory', mh.length === 3, JSON.stringify(mh.map(x => x.toEnabled)))
check('historial guarda motivo, autor y transición', mh.some(x => x.reason === 'Contrato vencido' && x.fromEnabled === null && x.toEnabled === false && x.changedBy === uid('admin@t.test')))
check('historial de F2 no incluye lo de F1', (await call('GET', `${M}/history`, A2)).data.every(x => x.facilityId === null))

// ── Garantías de BD de las banderas
const flagId = sql(`select id from module_flags where tenant_id='${TID}' and module='pharmacy'`)
check('SQL: no se elimina bandera', /no se eliminan/.test(sqlErr(`delete from module_flags where id='${flagId}'`)))
check('SQL: desactivar sin motivo rechazado', /motivo/.test(sqlErr(`insert into module_flags (tenant_id,module,enabled) values ('${TID}','billing',false)`)))
check('SQL: módulo fuera del conjunto (CHECK)', /chk_module_flags_module/.test(sqlErr(`insert into module_flags (tenant_id,module,enabled,reason) values ('${TID}','otro',false,'x')`)))
check('SQL: alcance duplicado (único por hospital/sede/módulo)', /uq_module_flags_scope/.test(sqlErr(`insert into module_flags (tenant_id,facility_id,module,enabled,reason) values ('${TID}','${F1}','pharmacy',false,'x')`)))
check('SQL: bandera de hospital duplicada (NULL no evade el único)', /uq_module_flags_scope/.test(sqlErr(`insert into module_flags (tenant_id,module,enabled) values ('${TID}','laboratory',true)`)))
check('SQL: alcance inmutable', /alcance/.test(sqlErr(`update module_flags set module='billing' where id='${flagId}'`)))
check('SQL: mismo estado rechazado', /ya está en ese estado/.test(sqlErr(`update module_flags set enabled=false where id='${flagId}'`)))
const fh = sql(`select id from module_flag_history where tenant_id='${TID}' limit 1`)
check('historial de módulos inmutable (UPDATE)', /append-only|inmutable|no se puede/i.test(sqlErr(`update module_flag_history set reason='x' where id='${fh}'`)))
check('historial de módulos inmutable (DELETE)', /append-only|inmutable|no se puede/i.test(sqlErr(`delete from module_flag_history where id='${fh}'`)))
check('hospital_app sin DELETE en banderas', /permission denied/.test(appSql(`delete from module_flags`)))

// ── Concurrencia en banderas
const flips = await Promise.all(Array.from({ length: 8 }, () => call('PUT', `${M}/billing`, A, { scope: 'hospital', enabled: false, reason: 'Carrera' })))
check('8 desactivaciones simultáneas: 1 gana, 7 conflictos', flips.filter(r => r.status === 200).length === 1 && flips.filter(r => r.status === 409).length === 7, flips.map(r => r.status).join())
check('una sola fila y un solo evento', Number(sql(`select count(*) from module_flags where tenant_id='${TID}' and module='billing'`)) === 1 && Number(sql(`select count(*) from module_flag_history where tenant_id='${TID}' and module='billing'`)) === 1)

// ── Permisos
check('médico sin permiso: no lista servicios 403', (await call('GET', S, PHYS)).status === 403)
check('médico sin permiso: no lee effective 403', (await call('GET', `${M}/effective`, PHYS)).status === 403)
check('auditor de calidad lee 200', (await call('GET', S, AUD)).status === 200 && (await call('GET', `${M}/effective`, AUD)).status === 200)
check('auditor de calidad no escribe 403', (await mk({ name: 'Nope' }, AUD)).status === 403 && (await call('PUT', `${M}/billing`, AUD, { scope: 'hospital', enabled: true })).status === 403)
check('director médico configura', (await mk({ name: 'Imágenes', serviceType: 'imaging' }, DIR)).status === 201)
check('sin token 401', (await call('GET', S, null)).status === 401)

// ── RLS / aislamiento
check('B no ve servicios de A', (await call('GET', `${S}/${id1}`, BA)).status === 404)
check('B lista solo lo suyo', (await call('GET', S, BA)).data.every(x => x.id !== id1))
check('B no modifica servicios de A', (await call('PATCH', `${S}/${id1}`, BA, { capacity: 1 })).status === 404)
check('B no ve banderas de A', (await call('GET', M, BA)).data.length === 0 && find(await eff(BA), 'pharmacy')?.enabled === true)
check('RLS: hospital_app sin tenant no ve filas', appSql(`select 1 from hospital_services`) === 'OK')
check('RLS activo en las 5 tablas', Number(sql(`select count(*) from pg_tables where tablename in ('hospital_services','hospital_service_schedules','hospital_service_history','module_flags','module_flag_history') and rowsecurity`)) === 5)

// ── Auditoría
const aud = (cond) => Number(sql(`select count(*) from audit_logs where tenant_id='${TID}' and ${cond}`))
check('auditoría de alta de servicio', aud(`action='CREATE' and resource_type='hospital_service'`) >= 3)
check('auditoría de cambio de estado del servicio', aud(`action='STATE_CHANGE' and resource_type='hospital_service' and resource_id='${id2}'`) === 2)
check('auditoría del horario', aud(`resource_type='hospital_service_schedule' and resource_id='${id1}'`) >= 3)
check('auditoría de bandera de módulo con motivo', aud(`action='STATE_CHANGE' and resource_type='module_flag' and after_summary->>'reason'='Contrato vencido'`) === 1)
check('los intentos fallidos no dejan auditoría', aud(`resource_type='module_flag' and after_summary->>'module'='billing'`) === 1)
report()
