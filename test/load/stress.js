// (e) Estrés: sube VUs sin pausa (sin sleep) hasta que la p95 pase de 3 s o los errores superen 5 %; ahí aborta
// (abortOnFail) y ese escalón es el punto de quiebre. Los umbrales "de quiebre" son más laxos que los de aceptación.
import { loginWithContext, mixed, summary } from './common.js'
export const options = {
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  stages: [20, 40, 60, 80, 100, 150, 200].flatMap(t => [{ duration: '15s', target: t }, { duration: '30s', target: t }]).concat([{ duration: '20s', target: 0 }]),
  thresholds: {
    http_req_duration: [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '20s' }],
    http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '20s' }]
  }
}
export const setup = () => loginWithContext()
export default function (token) { mixed(token) }
export const handleSummary = summary('stress')
