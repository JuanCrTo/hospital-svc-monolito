import { camelize } from 'src/payroll/utils/row.util'

type Row = Record<string, unknown>

/** Definición para lecturas generales: el valor por defecto de un parámetro sensible no se expone (solo si existe). */
export function mapDefinition(row: Row): Record<string, unknown> {
  const out = camelize<Record<string, unknown>>(row, ['minValue', 'maxValue'])
  out.hasDefault = row.default_value !== null && row.default_value !== undefined
  if (row.is_sensitive) out.defaultValue = null
  return out
}

export function mapValue(row: Row): Record<string, unknown> {
  return camelize(row)
}

export function mapRequest(row: Row): Record<string, unknown> {
  return camelize(row)
}

export function mapProfile(row: Row): Record<string, unknown> {
  const out = camelize<Record<string, unknown>>(row)
  out.nitFull = `${String(row.nit)}-${String(row.nit_dv)}`
  return out
}

/** Valor efectivo ya resuelto: sede → hospital → defecto → ninguno. */
export function mapEffective(row: Row): Record<string, unknown> {
  const facility = row.f_version !== null && row.f_version !== undefined
  const hospital = row.h_version !== null && row.h_version !== undefined
  const hasDefault = row.default_value !== null && row.default_value !== undefined
  const source = facility ? 'facility' : hospital ? 'hospital' : hasDefault ? 'default' : 'none'
  const value = facility ? row.f_value : hospital ? row.h_value : hasDefault ? row.default_value : null
  return {
    definitionId: row.id,
    code: row.code,
    name: row.name,
    valueType: row.value_type,
    scope: row.scope,
    isSensitive: row.is_sensitive,
    value,
    source,
    version: facility ? row.f_version : hospital ? row.h_version : null,
    effectiveFrom: facility ? row.f_from : hospital ? row.h_from : null
  }
}
