// Siembra de datos para las pruebas de carga (sobre la pila desechable de test/integrity).
// Crea un hospital "ld", un profesional con agenda los 7 días, y N pacientes. Escribe load-seed.json.
// Uso: IT_API_PORT=4991 IT_PG_CONTAINER=... node test/load/seed.mjs [pacientes=1000]
import { writeFileSync } from 'node:fs'
import { call, setupTenant, uid, day } from '../integrity/lib.mjs'

const N = Number(process.argv[2] ?? 1000)
const { T, F1, tokens } = await setupTenant('ld', 'admin@t.test', [['doc@t.test', ['physician']]])
const A = tokens.admin
const providerId = uid('doc@t.test')
for (let wd = 0; wd < 7; wd++) await call('POST', '/appointments/schedules', A, { providerId, weekday: wd, startTime: '08:00', endTime: '17:00', slotMinutes: 20 })

let done = 0
const worker = async w => {
  for (let i = w; i < N; i += 10) {
    const r = await call('POST', '/patients', A, { identificationType: 'cedula', identification: String(7000000 + i), firstname: 'Carga', middlename: 'B', lastname: `P${i}`, secondlastname: 'D', birth: '1990-01-01', location: 'x' })
    if (r.status === 201) done++
  }
}
await Promise.all(Array.from({ length: 10 }, (_, w) => worker(w)))
const out = { tenantId: T.id, facilityId: F1, providerId, from: day(1), to: day(7), patients: done, loginUsers: ['admin@t.test', 'doc@t.test', 'dir@t.test', 'local@t.test', 'shared@t.test', 'billing@t.test', 'claims@t.test', 'contracts@t.test', 'cartera@t.test', 'auditor@t.test', 'cashier@t.test', 'sec@t.test'] }
writeFileSync(new URL('./load-seed.json', import.meta.url), JSON.stringify(out, null, 1))
console.log(`seed OK: ${done}/${N} pacientes`)
