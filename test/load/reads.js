// (b) Lecturas autenticadas: lista de pacientes y disponibilidad de agenda. Token reutilizado desde setup().
import { sleep } from 'k6'
import { loginWithContext, listPatients, availability, thresholds, summary } from './common.js'
export const options = {
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  stages: [{ duration: '20s', target: 10 }, { duration: '40s', target: 20 }, { duration: '10s', target: 0 }],
  thresholds: { read_duration: thresholds.read_duration, http_req_failed: thresholds.http_req_failed, errors_5xx: thresholds.errors_5xx }
}
export const setup = () => loginWithContext()
export default function (token) {
  Math.random() < 0.6 ? listPatients(token) : availability(token)
  sleep(0.2)
}
export const handleSummary = summary('reads')
