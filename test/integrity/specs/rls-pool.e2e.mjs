// Aislamiento RLS bajo contención del pool: cada petición debe consultar SIEMPRE con su propio hospital/usuario.
import { call, check, report, setupTenant, login } from '../lib.mjs'

const A = await setupTenant('ha', 'admin@t.test', [])
const B = await setupTenant('hb', 'badmin@t.test', [])
const N = 15
const mk = (token, prefix, i) =>
  call('POST', '/patients', token, { identificationType: 'cedula', identification: `${prefix}${1000 + i}`, firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })
for (let i = 0; i < N; i++) {
  await mk(A.tokens.admin, '7', i)
  await mk(B.tokens.admin, '8', i)
}
const P = await login('platform@t.test')

const ownOnly = (r, prefix) => r.status === 200 && Array.isArray(r.data) && r.data.length >= N && r.data.every(p => String(p.identification).startsWith(prefix))
let leaks = 0, errors = 0, total = 0
const statuses = {}
for (let round = 0; round < 4; round++) {
  const reqs = []
  for (let i = 0; i < 60; i++) {
    reqs.push(call('GET', '/patients', A.tokens.admin).then(r => ['A', r]))
    reqs.push(call('GET', '/patients', B.tokens.admin).then(r => ['B', r]))
    if (i % 3 === 0) reqs.push(call('GET', '/platform/tenants', P).then(r => ['P', r]))
    if (i % 5 === 0) reqs.push(mk(A.tokens.admin, '7', 100 + round * 60 + i).then(r => ['W', r]))
  }
  for (const [who, r] of await Promise.all(reqs)) {
    total++
    statuses[r.status] = (statuses[r.status] ?? 0) + 1
    if (who === 'A' && !ownOnly(r, '7')) (r.status === 200 ? leaks++ : errors++)
    if (who === 'B') {
      if (r.status !== 200) errors++
      else if (!(r.data.length === N && r.data.every(p => String(p.identification).startsWith('8')))) leaks++
    }
    if ((who === 'P' || who === 'W') && ![200, 201].includes(r.status)) errors++
  }
}
check(`${total} concurrent requests (pool saturated): no request saw another hospital's patients`, leaks === 0, `leaks=${leaks}`)
check('no request failed (no 404/500 from a wrong RLS context)', errors === 0, JSON.stringify(statuses))
const finalB = await call('GET', '/patients', B.tokens.admin)
check('hospital B still sees exactly its own 15 patients (no platform elevation leaked)', finalB.data?.length === N, String(finalB.data?.length))
report()
