// (a) Login: corto, con usuarios sembrados distintos. Los inicios correctos no cuentan para el límite (solo los fallidos:
// 5 por cuenta y 20 por IP en la ventana); la fase final prueba ese límite con contraseña errónea: el 429 ES lo esperado.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { BASE, PASSWORD, JSON_H, seed, loginTime, errors5xx, throttled429, thresholds, summary } from './common.js'

export const options = {
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    login_ok: { executor: 'ramping-vus', startVUs: 1, stages: [{ duration: '15s', target: 5 }, { duration: '30s', target: 10 }, { duration: '10s', target: 0 }], exec: 'ok' },
    login_limit: { executor: 'per-vu-iterations', vus: 1, iterations: 25, startTime: '60s', exec: 'limit' }
  },
  thresholds: { login_duration: ['p(95)<1500'], 'http_req_failed{scenario:login_ok}': ['rate<0.01'], errors_5xx: ['count==0'] }
}

export function ok() {
  const email = seed.loginUsers[(__VU + __ITER) % seed.loginUsers.length]
  const r = http.post(`${BASE}/auth/sign-in`, JSON.stringify({ email, password: PASSWORD }), { headers: JSON_H, tags: { name: 'POST /auth/sign-in' } })
  loginTime.add(r.timings.duration)
  if (r.status >= 500) errors5xx.add(1)
  if (r.status === 429) throttled429.add(1)
  check(r, { 'sign-in 200/201': x => x.status === 200 || x.status === 201 })
  sleep(0.3)
}

// Una sola cuenta con contraseña errónea: tras 5 fallos debe responder 429 (límite por cuenta).
export function limit() {
  const r = http.post(`${BASE}/auth/sign-in`, JSON.stringify({ email: 'sec@t.test', password: 'Wrong#2026x' }), { headers: JSON_H, tags: { name: 'sign-in fallido' }, responseCallback: http.expectedStatuses(401, 429) })
  throttled429.add(r.status === 429 ? 1 : 0)
  check(r, { '401 o 429 (nunca 5xx)': x => x.status === 401 || x.status === 429 })
  console.log(`intento ${__ITER + 1}: ${r.status}`)
}
export const handleSummary = summary('login')
