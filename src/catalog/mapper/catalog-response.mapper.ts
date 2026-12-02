import { camelize, isoDate } from 'src/payroll/utils/row.util'

type Row = Record<string, unknown>

const dateOrNull = (value: unknown): string | null => (value === null || value === undefined ? null : isoDate(value))

export function mapType(row: Row): Record<string, unknown> {
  return camelize(row, ['itemCount', 'activeItemCount'])
}

export function mapItem(row: Row): Record<string, unknown> {
  const { tenant_id: tenantId, ...rest } = row
  const out = camelize<Record<string, unknown>>(rest, ['sortOrder'])
  out.validFrom = dateOrNull(row.valid_from)
  out.validTo = dateOrNull(row.valid_to)
  out.scope = tenantId === null || tenantId === undefined ? 'global' : 'hospital'
  delete out.changeImportId
  return out
}

export function mapHistory(row: Row): Record<string, unknown> {
  const out = camelize<Record<string, unknown>>(row)
  delete out.tenantId
  return out
}
