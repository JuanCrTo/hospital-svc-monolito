// Réplica de la redacción de LoggerService (no exportada) con claves adicionales.
const SENSITIVE_KEY = /password|passwd|token|authorization|secret|api[_-]?key|cookie|hash|otp|pin_?code|private[_-]?key|credential/i
const MAX_DEPTH = 8

export const REDACTED = '[redacted]'

export const redactValue = (value: unknown, depth = 0): unknown => {
  if (value === null || value === undefined) return value
  if (depth >= MAX_DEPTH) return '[truncated]'
  if (Array.isArray(value)) return value.map(item => redactValue(item, depth + 1))
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>((acc, [key, item]) => {
      acc[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactValue(item, depth + 1)
      return acc
    }, {})
  }
  return value
}

export const redactSummary = (summary: Record<string, unknown> | null): Record<string, unknown> | null =>
  summary ? (redactValue(summary) as Record<string, unknown>) : null
