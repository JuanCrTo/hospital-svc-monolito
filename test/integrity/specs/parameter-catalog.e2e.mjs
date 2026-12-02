// Plantilla de parámetros conocidos (`GET /parameters/catalog`, `POST /parameters/catalog/apply`): el hospital ve los parámetros
// que el sistema lee por código (ventanas del portal), los crea con un clic con el código exacto, defecto y límites, sin duplicar
// (tampoco con peticiones simultáneas), con permisos, auditoría y aislamiento; el portal usa lo creado.
import { call, check, fmt, ok, report, setupTenant, sql } from '../lib.mjs'

const DELIVERY = 'medication_request.delivery_window_days'
const RENEWAL = 'medication_request.renewal_window_days'

async function hospital(slug, admin, idn) {
  const H = await setupTenant(slug, admin, [['contracts@t.test', ['hospital_configurator']], ['doc@t.test', ['medical_director']]])
  await call('POST', '/portal/auth/register', null, { hospitalSlug: slug, email: `pac.${slug}@t.test`, password: 'Paciente#2026', acceptTerms: true, acceptDataPolicy: true, patient: { identificationType: 'cedula', identification: idn, firstname: 'Ana', middlename: 'B', lastname: 'Ruiz', secondlastname: 'D', birth: '1990-01-01', location: 'x' } })
  const PT = (await call('POST', '/auth/sign-in', null, { email: `pac.${slug}@t.test`, password: 'Paciente#2026' })).data?.access_token
  return { T: H.T.id, CFG: H.tokens['contracts@t.test'], MD: H.tokens['doc@t.test'], PT }
}

const A = await hospital('pca', 'admin@t.test', '8401')
const B = await hospital('pcb', 'badmin@t.test', '8402')
check('setup: dos hospitales con configurador, lector y paciente', !!(A.CFG && A.MD && A.PT && B.CFG))

const cat = h => call('GET', '/parameters/catalog', h)
const item = (r, code) => r.data?.items?.find(i => i.code === code)

// 1. Catálogo
const c0 = await cat(A.CFG)
check('catálogo con las dos ventanas del portal, sin instalar', ok(c0) && item(c0, DELIVERY)?.installed === false && item(c0, RENEWAL)?.installed === false, fmt(c0))
check('defecto, tipo y rango en el catálogo', item(c0, DELIVERY)?.defaultValue === 30 && item(c0, DELIVERY)?.maxValue === 180 && item(c0, RENEWAL)?.defaultValue === 90 && item(c0, RENEWAL)?.maxValue === 365 && item(c0, RENEWAL)?.valueType === 'int')
check('descripción y área en español', /portal/i.test(item(c0, DELIVERY)?.description ?? '') && item(c0, DELIVERY)?.area === 'Portal del paciente')
check('quien solo lee (parameter:read) ve el catálogo', ok(await cat(A.MD)))
check('sin token → 401', (await call('GET', '/parameters/catalog', null)).status === 401)
check('el paciente no ve el catálogo', [401, 403].includes((await cat(A.PT)).status))

// 2. Permisos de escritura
check('sin parameter:write no se aplica la plantilla (403)', (await call('POST', '/parameters/catalog/apply', A.MD, {})).status === 403)
check('el paciente no aplica la plantilla', [401, 403].includes((await call('POST', '/parameters/catalog/apply', A.PT, {})).status))
check('código desconocido → 400', (await call('POST', '/parameters/catalog/apply', A.CFG, { codes: ['otro.parametro'] })).status === 400)

// 3. Crear uno solo
const a1 = await call('POST', '/parameters/catalog/apply', A.CFG, { codes: [DELIVERY] })
check('crea solo el pedido', ok(a1) && JSON.stringify(a1.data) === JSON.stringify({ created: [DELIVERY], skipped: [] }), fmt(a1))
const row = sql(`select value_type||'|'||scope||'|'||default_value::text||'|'||min_value::int||'|'||max_value::int||'|'||is_sensitive||'|'||(description is not null) from parameter_definitions where tenant_id='${A.T}' and code='${DELIVERY}'`)
check('BD: código exacto, int, hospital, defecto 30, 1..180, no sensible, con descripción', row === 'int|hospital|30|1|180|false|true', row)

// 4. Todos los que faltan, simultáneos: sin duplicar
const [p1, p2, p3] = await Promise.all([1, 2, 3].map(() => call('POST', '/parameters/catalog/apply', A.CFG, {})))
const createdAll = [p1, p2, p3].flatMap(r => r.data?.created ?? [])
check('3 aplicaciones simultáneas: todas responden 200', [p1, p2, p3].every(ok), [p1, p2, p3].map(fmt).join(' / '))
check('la renovación se crea una sola vez y la entrega se omite', JSON.stringify(createdAll) === JSON.stringify([RENEWAL]) && [p1, p2, p3].every(r => r.data.skipped.includes(DELIVERY)), JSON.stringify([p1, p2, p3].map(r => r.data)))
check('BD: una definición por código', sql(`select count(*) from parameter_definitions where tenant_id='${A.T}' and code in ('${DELIVERY}','${RENEWAL}')`) === '2')
const c1 = await cat(A.CFG)
check('catálogo: ambos instalados con su id', item(c1, DELIVERY)?.installed && !!item(c1, RENEWAL)?.definitionId && item(c1, RENEWAL)?.isActive === true)
const again = await call('POST', '/parameters/catalog/apply', A.CFG, {})
check('reaplicar no crea nada', ok(again) && again.data.created.length === 0 && again.data.skipped.length === 2)

// 5. Auditoría
check('auditoría: un CREATE de parameter_definition por parámetro', sql(`select count(*) from audit_logs where tenant_id='${A.T}' and resource_type='parameter_definition' and action='CREATE'`) === '2')

// 6. El portal usa lo creado: defecto y luego un valor asignado
const w0 = await call('GET', '/portal/medication-requests/windows', A.PT)
check('portal: con la plantilla y sin valor, ventanas 30/90', ok(w0) && w0.data.deliveryWindowDays === 30 && w0.data.renewalWindowDays === 90, fmt(w0))
const set = await call('PUT', `/parameters/definitions/${item(c1, RENEWAL).definitionId}/value`, A.CFG, { value: 45, reason: 'Política de renovación' })
check('se asigna valor 45 a la renovación', ok(set), fmt(set))
check('portal: la renovación pasa a 45', (await call('GET', '/portal/medication-requests/windows', A.PT)).data?.renewalWindowDays === 45)
const bad = await call('PUT', `/parameters/definitions/${item(c1, RENEWAL).definitionId}/value`, A.CFG, { value: 400, reason: 'Fuera de rango' })
check('el rango de la plantilla lo hace cumplir la BD (400 días → rechazado)', !ok(bad), fmt(bad))

// 7. Aislamiento
const cb = await cat(B.CFG)
check('otro hospital: nada instalado', ok(cb) && cb.data.items.every(i => !i.installed), fmt(cb))
check('BD: B sin definiciones', sql(`select count(*) from parameter_definitions where tenant_id='${B.T}'`) === '0')

report()
