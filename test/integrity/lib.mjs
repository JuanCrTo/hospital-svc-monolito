// Utilidades comunes de las pruebas de integridad (BD y API desechables; ver README.md).
import { execSync } from 'node:child_process'
export const BASE = `http://127.0.0.1:${process.env.IT_API_PORT ?? 4999}/api/v1`
const PG = process.env.IT_PG_CONTAINER ?? 'his-it-postgres'
const results = []
let failures = 0
export const sql = q => execSync(`docker exec ${PG} psql -U hospital -d hv -tAc "${q}"`).toString().trim()
/** Consulta como el rol de la API (hospital_app): sin superusuario, con RLS y privilegios mínimos. */
export const appSql = q => {
  try {
    execSync(`docker exec -e PGPASSWORD=app ${PG} psql -h 127.0.0.1 -U hospital_app -d hv -v ON_ERROR_STOP=1 -tAc "${q}"`, { stdio: 'pipe' })
    return 'OK'
  } catch (e) {
    return e.stderr.toString()
  }
}
export const sqlErr = q => { try { sql(q); return 'OK' } catch (e) { return e.stderr.toString() } }
export async function call(method, path, token, body, headers = {}) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, data: json?.data, message: json?.message, raw: json }
}
export const check = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + extra}`); if (!cond) failures++ }
export const fmt = r => `${r.status} ${JSON.stringify(r.message)?.slice(0, 220)}`
export const ok = r => [200, 201, 204].includes(r.status)
export const login = async e => (await call('POST', '/auth/sign-in', null, { email: e, password: 'Pass#2026x' })).data?.access_token
export const uid = e => sql(`select id from users where email='${e}'`)
export const ctx = async (email, tenantId, facilityId) => (await call('POST', '/auth/context', await login(email), { tenantId, facilityId })).data?.access_token
export function report() {
  console.log(results.join('\n'))
  console.log(`\n${results.length - failures}/${results.length} passed`)
  process.exit(failures ? 1 : 0)
}

/** Hospital con sede F1, admin con sede y miembros con roles en F1. Devuelve tokens con contexto. */
export async function setupTenant(slug, adminEmail, members) {
  const P = await login('platform@t.test')
  const T = (await call('POST', '/platform/tenants', P, { name: slug.toUpperCase(), slug, initialFacility: { name: 'F1', code: 'F1' }, adminEmail })).data
  let A = await login(adminEmail)
  const F1 = (await call('GET', '/iam/facilities', A)).data[0].id
  const roles = (await call('GET', '/iam/roles', A)).data
  const R = c => roles.find(r => r.code === c).id
  const adminMid = (await call('GET', '/iam/memberships', A)).data.find(m => m.userEmail === adminEmail).id
  await call('POST', `/iam/memberships/${adminMid}/facilities`, A, { facilityId: F1 })
  A = await login(adminEmail)
  for (const [email, codes] of members) {
    const m = (await call('POST', '/iam/memberships', A, { email, roleIds: codes.map(R) })).data
    await call('POST', `/iam/memberships/${m.id}/facilities`, A, { facilityId: F1 })
  }
  const tokens = { admin: await ctx(adminEmail, T.id, F1) }
  for (const [email] of members) tokens[email] = await ctx(email, T.id, F1)
  return { T, F1, tokens, P }
}

let _seq = 0
/** Paciente nuevo en el hospital del token (staff). */
export async function newPatient(token, base = 9000) {
  const r = await call('POST', '/patients', token, { identificationType: 'cedula', identification: String(base + ++_seq + Math.floor(Math.random() * 1e6)), firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })
  return r.data?.id
}
/** Encuentro abierto del paciente con el profesional dueño del token. */
export async function newEncounter(token, patientId, providerEmail) {
  return (await call('POST', '/clinical/encounters', token, { patientId, providerId: uid(providerEmail) })).data?.id
}
/** Línea de prescripción con dosificación estructurada válida. */
export const rxLine = (medicationId, quantity = 2, extra = {}) => ({ medicationId, doseAmount: 1, doseUnit: 'tableta', route: 'oral', frequencyHours: 8, durationDays: 1, quantity, ...extra })
export const day = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)

/** Lote creado por la API (entrada de mercancía validada). */
export async function receiveLot(token, medicationId, lotNumber, expiresOn, quantity, unitCost = 1000) {
  return (await call('POST', '/pharmacy/inventory/lots', token, { medicationId, lotNumber, expiresOn, quantity, unitCost, reason: 'Compra' })).data?.id
}
/** Lote sembrado por SQL (p. ej. ya vencido, que la API no admite): la entrada pasa igualmente por el libro mayor. */
export function seedLotSql(tenantId, facilityId, medicationId, lotNumber, expiresOn, quantity, performedByEmail) {
  // Las tablas de farmacia tienen FORCE RLS: también el dueño necesita el hospital en la sesión.
  const ctx = `select set_config('app.tenant_id','${tenantId}',false);`
  const out = sql(`${ctx} insert into inventory_items (tenant_id, facility_id, medication_id, lot_number, expires_on, quantity_on_hand) values ('${tenantId}','${facilityId}','${medicationId}','${lotNumber}','${expiresOn}',0) returning id`)
  const id = (out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []).filter(v => v !== tenantId).pop()
  sql(`${ctx} insert into stock_movements (tenant_id, facility_id, inventory_item_id, movement_type, quantity, balance_after, performed_by, reason) values ('${tenantId}','${facilityId}','${id}','receipt',${quantity},0,'${uid(performedByEmail)}','Siembra de prueba')`)
  return id
}
