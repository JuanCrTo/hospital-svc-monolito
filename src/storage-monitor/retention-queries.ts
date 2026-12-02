/**
 * Consultas compartidas de totales y retención de archivos clínicos. Las usan el monitor de almacenamiento
 * (`storage-monitor.service.ts`) y el informe de consola (`seeds/storage-retention-report.ts`). SOLO LECTURA.
 *
 * Funciones puras: reciben un ejecutor `query(sql, params)` (p. ej. `DataSource.query`) y el llamador decide el
 * contexto (plataforma) en que se ejecutan.
 *
 * Regla de conservación: cada archivo se conserva al menos `retentionYears` años desde la última atención del
 * paciente (el encuentro más reciente: cierre o apertura); si no tiene encuentros, desde la fecha del archivo
 * (y nunca antes de esa fecha). Un archivo "vencido" solo es candidato a revisión: nunca se borra solo.
 * Los anulados y los adjuntos de órdenes canceladas también cuentan para "vencidos": se conservan por trazabilidad.
 */

export const DEFAULT_RETENTION_YEARS = 15

export type QueryRunner = (sql: string, params?: unknown[]) => Promise<any[]>

export type FileKind = 'patient_document' | 'order_attachment'
export type FileState = 'active' | 'voided' | 'cancelled_order'

/** Una fila por hospital × tipo × estado. */
export interface RetentionGroupRow {
  tenantId: string
  tenantName: string
  kind: FileKind
  state: FileState
  files: number
  /** Texto: la suma puede exceder el rango seguro de los enteros de JS en la base. */
  bytes: string
  /** Fecha (YYYY-MM-DD) más temprana hasta la que hay que conservar algún archivo del grupo. */
  oldestRetainUntil: string | null
  expired: number
}

export interface TenantTotals {
  tenantId: string
  tenantName: string
  activeFiles: number
  activeBytes: number
  voidedFiles: number
  voidedBytes: number
  expiredFiles: number
}

export const retentionYearsFrom = (raw: string | undefined | null): number => (Number(raw) > 0 ? Number(raw) : DEFAULT_RETENTION_YEARS)

export const RETENTION_GROUPS_SQL = `
WITH last_care AS (
  SELECT patient_id, max(coalesce(closed_at, opened_at)) AS at FROM encounters GROUP BY patient_id
), files AS (
  SELECT d.tenant_id, 'patient_document' AS kind,
         CASE WHEN d.deleted_at IS NULL THEN 'active' ELSE 'voided' END AS state,
         d.size_bytes, greatest(coalesce(lc.at, d.created_at), d.created_at) AS last_at
    FROM patient_documents d LEFT JOIN last_care lc ON lc.patient_id = d.patient_id
  UNION ALL
  SELECT a.tenant_id, 'order_attachment',
         CASE WHEN o.status = 'cancelled' THEN 'cancelled_order' ELSE 'active' END,
         a.size_bytes, greatest(coalesce(lc.at, a.created_at), a.created_at)
    FROM attachments a JOIN clinical_orders o ON o.id = a.order_id LEFT JOIN last_care lc ON lc.patient_id = o.patient_id
)
SELECT t.id AS tenant_id, t.name AS tenant_name, f.kind, f.state, count(*)::int AS files, sum(f.size_bytes)::text AS bytes,
       to_char(min(f.last_at + make_interval(years => $1)), 'YYYY-MM-DD') AS oldest_retain_until,
       count(*) FILTER (WHERE f.last_at + make_interval(years => $1) < now())::int AS expired
  FROM files f JOIN tenants t ON t.id = f.tenant_id
 GROUP BY t.id, t.name, f.kind, f.state
 ORDER BY t.name, t.id, f.kind, (f.state = 'active'), f.state`
// Orden del informe histórico: adjuntos antes que documentos; dentro de cada tipo, anulados/cancelados antes que vigentes.

export const KNOWN_PUBLIC_IDS_SQL = 'SELECT public_id FROM patient_documents UNION SELECT public_id FROM attachments'

export async function retentionGroups(query: QueryRunner, retentionYears: number): Promise<RetentionGroupRow[]> {
  const rows = await query(RETENTION_GROUPS_SQL, [retentionYears])
  return rows.map(r => ({
    tenantId: r.tenant_id,
    tenantName: r.tenant_name,
    kind: r.kind,
    state: r.state,
    files: Number(r.files),
    bytes: String(r.bytes ?? '0'),
    oldestRetainUntil: r.oldest_retain_until ?? null,
    expired: Number(r.expired)
  }))
}

/** Agrega los grupos por hospital: "anulados" = documentos anulados + adjuntos de órdenes canceladas. */
export function tenantTotalsFromGroups(groups: RetentionGroupRow[]): TenantTotals[] {
  const byTenant = new Map<string, TenantTotals>()
  for (const g of groups) {
    let t = byTenant.get(g.tenantId)
    if (!t) {
      t = { tenantId: g.tenantId, tenantName: g.tenantName, activeFiles: 0, activeBytes: 0, voidedFiles: 0, voidedBytes: 0, expiredFiles: 0 }
      byTenant.set(g.tenantId, t)
    }
    if (g.state === 'active') {
      t.activeFiles += g.files
      t.activeBytes += Number(g.bytes)
    } else {
      t.voidedFiles += g.files
      t.voidedBytes += Number(g.bytes)
    }
    t.expiredFiles += g.expired
  }
  return [...byTenant.values()]
}

export async function tenantTotals(query: QueryRunner, retentionYears: number): Promise<TenantTotals[]> {
  return tenantTotalsFromGroups(await retentionGroups(query, retentionYears))
}

export async function knownPublicIds(query: QueryRunner): Promise<Set<string>> {
  const rows: Array<{ public_id: string }> = await query(KNOWN_PUBLIC_IDS_SQL)
  return new Set(rows.map(r => r.public_id))
}

/** Identificadores del proveedor sin registro en la base (huérfanos), en el orden recibido. */
export const findOrphans = (providerIds: Iterable<string>, known: Set<string>): string[] => [...providerIds].filter(id => !known.has(id))
