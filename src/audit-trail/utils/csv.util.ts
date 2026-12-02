/** Escapa un valor para CSV (RFC 4180) y neutraliza inyección de fórmulas. */
export const csvCell = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const csvLine = (values: unknown[]): string => `${values.map(csvCell).join(',')}\r\n`
