import { ReportScope } from '../interfaces/report.interface'

/** Parámetros estándar de las consultas de reportes: $1 hospital, $2 sedes, $3 desde, $4 hasta. */
export const args = (s: ReportScope): unknown[] => [s.tenantId, s.facilityIds, s.from, s.to]

/**
 * Rango [desde, hasta] inclusivo en la zona horaria de la sede (alias `f` = facilities). Se escribe como comparación directa de
 * la columna para que los índices (tenant, sede, fecha) se puedan usar.
 */
export const inRange = (column: string): string =>
  `${column} >= (($3::date)::timestamp AT TIME ZONE f."timezone") AND ${column} < (($4::date + 1)::timestamp AT TIME ZONE f."timezone")`
