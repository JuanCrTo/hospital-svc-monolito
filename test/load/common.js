// Utilidades comunes de los escenarios k6. Los escenarios corren contra la pila desechable (nunca contra desarrollo).
import http from 'k6/http'
import { check } from 'k6'
import { Counter, Trend } from 'k6/metrics'

export const BASE = __ENV.BASE_URL || 'http://127.0.0.1:4991/api/v1'
export const PASSWORD = __ENV.IT_PASSWORD || 'Pass#2026x'
export const seed = JSON.parse(open('./load-seed.json'))
const RUN = Number(__ENV.RUN || 1) % 90 // distingue ejecuciones para que las identificaciones no choquen

export const JSON_H = { 'content-type': 'application/json' }
export const readTime = new Trend('read_duration', true)
export const writeTime = new Trend('write_duration', true)
export const loginTime = new Trend('login_duration', true)
export const errors5xx = new Counter('errors_5xx')
export const throttled429 = new Counter('responses_429')

// Umbrales del enunciado: lecturas p95 < 800 ms, escrituras p95 < 1500 ms, errores < 1 %.
export const thresholds = {
  read_duration: ['p(95)<800'],
  write_duration: ['p(95)<1500'],
  http_req_failed: ['rate<0.01'],
  errors_5xx: ['count==0']
}

/** setup(): un solo inicio de sesión con contexto (hospital+sede) para reutilizar el token en todas las iteraciones. */
export function loginWithContext(email = 'admin@t.test') {
  const r = http.post(`${BASE}/auth/sign-in`, JSON.stringify({ email, password: PASSWORD }), { headers: JSON_H, tags: { name: 'setup' } })
  const t = r.json('data.access_token')
  const c = http.post(`${BASE}/auth/context`, JSON.stringify({ tenantId: seed.tenantId, facilityId: seed.facilityId }), { headers: { ...JSON_H, authorization: `Bearer ${t}` }, tags: { name: 'setup' } })
  const token = c.json('data.access_token')
  if (!token) throw new Error(`setup: sin token (sign-in ${r.status}, context ${c.status})`)
  return token
}

const auth = token => ({ headers: { ...JSON_H, authorization: `Bearer ${token}` } })

function track(res, trend) {
  trend.add(res.timings.duration)
  if (res.status >= 500) errors5xx.add(1)
  if (res.status === 429) throttled429.add(1)
}

export function listPatients(token) {
  const q = Math.random() < 0.5 ? '' : `?identification=${7000000 + Math.floor(Math.random() * seed.patients)}`
  const res = http.get(`${BASE}/patients${q}`, { ...auth(token), tags: { name: q ? 'GET /patients?identification' : 'GET /patients' } })
  track(res, readTime)
  check(res, { 'GET /patients 200': r => r.status === 200 })
  return res
}

export function availability(token) {
  const res = http.get(`${BASE}/appointments/availability?providerId=${seed.providerId}&from=${seed.from}&to=${seed.to}`, { ...auth(token), tags: { name: 'GET /appointments/availability' } })
  track(res, readTime)
  check(res, { 'availability 200': r => r.status === 200 })
  return res
}

export function createPatient(token) {
  const id = String(2000000000 + RUN * 10000000 + __VU * 100000 + __ITER)
  const res = http.post(`${BASE}/patients`, JSON.stringify({ identificationType: 'cedula', identification: id, firstname: 'Carga', middlename: 'B', lastname: 'K6', secondlastname: 'D', birth: '1990-01-01', location: 'x' }), { ...auth(token), tags: { name: 'POST /patients' } })
  track(res, writeTime)
  check(res, { 'POST /patients 201': r => r.status === 201 })
  return res
}

/** Mezcla 80 % lecturas (lista, agenda) / 20 % escrituras. */
export function mixed(token) {
  const p = Math.random()
  if (p < 0.5) listPatients(token)
  else if (p < 0.8) availability(token)
  else createPatient(token)
}

export function summary(name) {
  return data => ({ [`${__ENV.OUT || '/load/results'}/${name}.json`]: JSON.stringify(data, null, 1), stdout: textSummary(data) })
}

function textSummary(d) {
  const m = d.metrics
  const f = (k, s) => (m[k]?.values?.[s] ?? NaN).toFixed(1)
  const lines = [`\n== resumen ${__ENV.SCENARIO || ''}`,
    `reqs=${m.http_reqs.values.count} rps=${m.http_reqs.values.rate.toFixed(1)} fallos=${(m.http_req_failed.values.rate * 100).toFixed(2)}% 5xx=${m.errors_5xx?.values.count ?? 0} 429=${m.responses_429?.values.count ?? 0} vus_max=${m.vus_max.values.max}`,
    `http_req_duration ms: p50=${f('http_req_duration', 'med')} p95=${f('http_req_duration', 'p(95)')} p99=${f('http_req_duration', 'p(99)')} max=${f('http_req_duration', 'max')}`]
  for (const k of ['read_duration', 'write_duration', 'login_duration']) if (m[k]) lines.push(`${k} ms: p50=${f(k, 'med')} p95=${f(k, 'p(95)')} p99=${f(k, 'p(99)')}`)
  return lines.join('\n') + '\n'
}
