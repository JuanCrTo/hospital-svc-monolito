/** Escapa una celda CSV y neutraliza fórmulas de Excel (inyección CSV) solo en texto; los números negativos pasan tal cual. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Aplana un reporte (objetos/arreglos anidados) en filas `seccion, indicador, valor`. */
export function flatten(value: unknown, path = ''): Array<[string, string, unknown]> {
  if (value === null || typeof value !== 'object') {
    const dot = path.indexOf('.')
    const bracket = path.indexOf('[')
    const cut = [dot, bracket].filter(i => i >= 0).sort((a, b) => a - b)[0]
    return [cut === undefined ? [path, '', value] : [path.slice(0, cut), path.slice(cut).replace(/^\./, ''), value]]
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [`[${i}]`, v] as const) : Object.entries(value as object)
  return entries.flatMap(([k, v]) => flatten(v, path === '' ? String(k) : Array.isArray(value) ? `${path}${k}` : `${path}.${k}`))
}

export function toCsv(report: unknown): string {
  const rows = flatten(report)
  return ['seccion,indicador,valor', ...rows.map(r => r.map(csvCell).join(','))].join('\r\n') + '\r\n'
}

/** Números de numeric/count de PostgreSQL (texto) a number con 2 decimales como máximo. */
export const num = (v: unknown, digits = 2): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? Math.round(n * 10 ** digits) / 10 ** digits : 0
}
export const pct = (a: number, b: number): number | null => (b > 0 ? num((a / b) * 100) : null)
