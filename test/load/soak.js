// (f) Resistencia corta: carga constante moderada (SOAK_DURATION, 4 min por defecto) para observar el RSS de la API
// (ver soak.sh, que lo mide con ps antes/durante/después).
import { sleep } from 'k6'
import { loginWithContext, mixed, thresholds, summary } from './common.js'
export const options = { summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'], stages: [{ duration: '15s', target: 20 }, { duration: __ENV.SOAK_DURATION || '3m45s', target: 20 }, { duration: '10s', target: 0 }], thresholds }
export const setup = () => loginWithContext()
export default function (token) { mixed(token); sleep(0.3) }
export const handleSummary = summary('soak')
