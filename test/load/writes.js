// (c) Escrituras: alta de pacientes con identificaciones únicas (RUN distinto en cada ejecución: -e RUN=n).
import { sleep } from 'k6'
import { loginWithContext, createPatient, thresholds, summary } from './common.js'
export const options = {
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  stages: [{ duration: '15s', target: 5 }, { duration: '40s', target: 10 }, { duration: '5s', target: 0 }],
  thresholds: { write_duration: thresholds.write_duration, http_req_failed: thresholds.http_req_failed, errors_5xx: thresholds.errors_5xx }
}
export const setup = () => loginWithContext()
export default function (token) { createPatient(token); sleep(0.2) }
export const handleSummary = summary('writes')
