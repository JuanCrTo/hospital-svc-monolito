/** Analizador CSV (RFC 4180): comillas dobles, comillas escapadas, saltos de línea dentro de campos. Devuelve filas de celdas. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const input = text.replace(/^﻿/, '')
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++
      row.push(cell)
      cell = ''
      if (row.some(c => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  if (quoted) throw new Error('El CSV tiene comillas sin cerrar')
  row.push(cell)
  if (row.some(c => c.trim() !== '')) rows.push(row)
  return rows
}

/** Celda de exportación neutralizada contra inyección de fórmulas en hojas de cálculo. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Inverso de la neutralización al importar un archivo exportado por este módulo. */
export function undoNeutralization(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value
}
