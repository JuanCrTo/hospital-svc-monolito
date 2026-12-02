import { camelize, isoDate } from 'src/payroll/utils/row.util'

type Row = Record<string, unknown>

/** Cuenta enmascarada: solo los últimos 4 dígitos. */
export function maskAccount(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  return `${'*'.repeat(Math.max(text.length - 4, 4))}${text.slice(-4)}`
}

/** Proveedor para lecturas generales: NUNCA incluye el número de cuenta, solo su máscara. */
export function mapSupplier(row: Row): Record<string, unknown> {
  const { bank_account_number: account, ...rest } = row
  const out = camelize<Record<string, unknown>>(rest, [
    'paymentTermsDays',
    'expiredDocuments',
    'expiringDocuments',
    'ratingAverage',
    'evaluationCount'
  ])
  out.taxIdFull = `${String(row.tax_id)}-${String(row.tax_id_dv)}`
  out.bankAccountMasked = maskAccount(account)
  out.hasBanking = account !== null && account !== undefined
  return out
}

export function mapDocument(row: Row): Record<string, unknown> {
  const out = camelize<Record<string, unknown>>(row, ['daysToExpiry'])
  for (const key of ['issued_on', 'expires_on']) if (row[key]) out[key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = isoDate(row[key])
  return out
}

export function mapEvaluation(row: Row): Record<string, unknown> {
  return camelize<Record<string, unknown>>(row, ['quality', 'delivery', 'price', 'service', 'compliance', 'overall'])
}

/** Evita que Excel interprete una celda como fórmula (inyección CSV) y escapa comillas/separadores. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
