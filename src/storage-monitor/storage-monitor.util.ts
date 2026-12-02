/** Cálculo puro de umbrales del monitoreo de almacenamiento (sin E/S: se prueba con un cliente falso). */
import { ProviderUsage } from './storage-usage.client'

export type MonitorLevel = 'ok' | 'warning' | 'critical'

export interface UsageMetric {
  key: 'credits' | 'storage' | 'bandwidth'
  usage: number
  limit: number | null
  unit: 'credits' | 'bytes'
  /** % de la cuota; null si no hay límite (ni del proveedor ni configurado). */
  percent: number | null
  level: MonitorLevel
  limitSource: 'provider' | 'config' | null
}

export interface MonitorAlert {
  kind: 'quota' | 'orphans' | 'error'
  level: Exclude<MonitorLevel, 'ok'>
  metric?: UsageMetric['key']
  percent?: number
  count?: number
  message: string
}

export interface Thresholds {
  warnPct: number
  criticalPct: number
  /** Cuotas propias (bytes) para planes por créditos, que no traen límite por rubro. */
  storageQuotaBytes: number | null
  bandwidthQuotaBytes: number | null
}

const positive = (value: string | undefined): number | null => {
  const n = Number(value)
  return value !== undefined && value !== '' && Number.isFinite(n) && n > 0 ? n : null
}

export function readThresholds(env: (key: string) => string | undefined): Thresholds {
  const warnPct = positive(env('STORAGE_USAGE_WARN_PCT')) ?? 80
  const criticalPct = positive(env('STORAGE_USAGE_CRITICAL_PCT')) ?? 95
  return {
    warnPct: Math.min(warnPct, criticalPct),
    criticalPct: Math.max(warnPct, criticalPct),
    storageQuotaBytes: positive(env('STORAGE_QUOTA_BYTES')),
    bandwidthQuotaBytes: positive(env('STORAGE_BANDWIDTH_QUOTA_BYTES'))
  }
}

export function levelFor(percent: number | null, t: Pick<Thresholds, 'warnPct' | 'criticalPct'>): MonitorLevel {
  if (percent === null) return 'ok'
  if (percent >= t.criticalPct) return 'critical'
  if (percent >= t.warnPct) return 'warning'
  return 'ok'
}

const round2 = (n: number): number => Math.round(n * 100) / 100

function metric(
  key: UsageMetric['key'],
  unit: UsageMetric['unit'],
  usage: number,
  providerLimit: number | null,
  configLimit: number | null,
  t: Thresholds
): UsageMetric {
  const limit = providerLimit ?? configLimit
  const percent = limit && limit > 0 ? round2((usage / limit) * 100) : null
  return { key, unit, usage, limit, percent, level: levelFor(percent, t), limitSource: providerLimit ? 'provider' : configLimit ? 'config' : null }
}

export function computeMetrics(usage: ProviderUsage, t: Thresholds): UsageMetric[] {
  const out: UsageMetric[] = []
  if (usage.credits) {
    const m = metric('credits', 'credits', usage.credits.usage, usage.credits.limit, null, t)
    // Si Cloudinary ya trae el porcentaje, manda el suyo (redondea igual que su consola).
    if (usage.credits.usedPercent !== null && m.limit) {
      m.percent = round2(usage.credits.usedPercent)
      m.level = levelFor(m.percent, t)
    }
    out.push(m)
  }
  if (usage.storageBytes !== null) out.push(metric('storage', 'bytes', usage.storageBytes, usage.storageLimitBytes, t.storageQuotaBytes, t))
  if (usage.bandwidthBytes !== null) out.push(metric('bandwidth', 'bytes', usage.bandwidthBytes, usage.bandwidthLimitBytes, t.bandwidthQuotaBytes, t))
  return out
}

const LABEL: Record<UsageMetric['key'], string> = { credits: 'Créditos', storage: 'Almacenamiento', bandwidth: 'Ancho de banda' }

export function buildAlerts(metrics: UsageMetric[], orphanCount: number | null, t: Thresholds): MonitorAlert[] {
  const alerts: MonitorAlert[] = []
  for (const m of metrics) {
    if (m.level === 'ok' || m.percent === null) continue
    alerts.push({
      kind: 'quota',
      level: m.level,
      metric: m.key,
      percent: m.percent,
      message: `${LABEL[m.key]} al ${m.percent}% de la cuota (umbral ${m.level === 'critical' ? t.criticalPct : t.warnPct}%)`
    })
  }
  if (orphanCount && orphanCount > 0) {
    alerts.push({
      kind: 'orphans',
      level: 'warning',
      count: orphanCount,
      message: `${orphanCount} archivo(s) en el almacenamiento sin registro en la base (huérfanos)`
    })
  }
  return alerts
}

export function overallStatus(alerts: MonitorAlert[]): MonitorLevel {
  if (alerts.some(a => a.level === 'critical')) return 'critical'
  return alerts.length ? 'warning' : 'ok'
}

/** Agrupa huérfanos por carpeta de hospital (`hospital/<carpeta>`) sin exponer el nombre completo (lleva ids de pacientes). */
export function orphanFolders(orphans: string[]): Array<{ folder: string; count: number }> {
  const counts = new Map<string, number>()
  for (const id of orphans) {
    const folder = id.split('/').slice(0, 2).join('/')
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([folder, count]) => ({ folder, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 50)
}
