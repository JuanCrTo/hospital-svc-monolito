// (d) Mezcla 80/20 con rampa de VUs 1 -> 20 -> 50 y un pico corto.
import { sleep } from 'k6'
import { loginWithContext, mixed, thresholds, summary } from './common.js'
export const options = {
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  stages: [
    { duration: '30s', target: 20 }, { duration: '60s', target: 20 },
    { duration: '30s', target: 50 }, { duration: '60s', target: 50 },
    { duration: '10s', target: 80 }, { duration: '20s', target: 80 }, // pico
    { duration: '20s', target: 0 }
  ],
  thresholds
}
export const setup = () => loginWithContext()
export default function (token) { mixed(token); sleep(0.2) }
export const handleSummary = summary('mixed')
