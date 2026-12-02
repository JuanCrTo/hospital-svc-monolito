import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron } from '@nestjs/schedule'
import { DataSource } from 'typeorm'
import { logContextStorage } from 'src/common/logging/log-context.storage'
import { StorageUsageClient } from './storage-usage.client'
import { buildAlerts, computeMetrics, MonitorAlert, orphanFolders, overallStatus, readThresholds, UsageMetric } from './storage-monitor.util'
import { StorageMonitorRunDto, StorageTenantTotalsDto } from './dto/storage-monitor-response.dto'
import { findOrphans, knownPublicIds, QueryRunner, retentionYearsFrom, tenantTotals } from './retention-queries'

export const STORAGE_USAGE_CLIENT = Symbol('STORAGE_USAGE_CLIENT')

const ORPHAN_PREFIX = 'hospital/'

interface RunRow {
  id: string
  ran_at: Date
  trigger: 'scheduled' | 'manual'
  provider: string
  status: StorageMonitorRunDto['status']
  orphans_checked: boolean
  orphan_count: number | null
  metrics: UsageMetric[]
  tenants: StorageTenantTotalsDto[]
  orphan_folders: Array<{ folder: string; count: number }>
  alerts: MonitorAlert[]
  error: string | null
  duration_ms: number
}

/**
 * Vigila cuota/costo del almacenamiento de archivos (Cloudinary) y programa el informe de retención con búsqueda de
 * huérfanos. SOLO LECTURA sobre el proveedor y los archivos: nunca borra nada. Cada ejecución queda en
 * `storage_monitor_runs`; si se cruza un umbral o hay huérfanos, la fila lleva avisos que la consola de plataforma muestra.
 *
 * Variables: STORAGE_MONITOR_ENABLED (false por defecto), STORAGE_MONITOR_CRON (uso, diario), STORAGE_RETENTION_CRON
 * (uso + huérfanos, mensual), STORAGE_USAGE_WARN_PCT / STORAGE_USAGE_CRITICAL_PCT, STORAGE_QUOTA_BYTES /
 * STORAGE_BANDWIDTH_QUOTA_BYTES (cuotas propias para planes por créditos), CLINICAL_RETENTION_YEARS.
 */
@Injectable()
export class StorageMonitorService {
  private readonly logger = new Logger(StorageMonitorService.name)
  private running = false

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    @Inject(STORAGE_USAGE_CLIENT) private readonly client: StorageUsageClient
  ) {}

  private enabled(): boolean {
    return this.configService.get<string>('STORAGE_MONITOR_ENABLED') === 'true'
  }

  @Cron(process.env.STORAGE_MONITOR_CRON || '0 6 * * *', { name: 'storage-monitor-usage' })
  async scheduledUsage(): Promise<void> {
    if (this.enabled()) await this.scheduled(false)
  }

  @Cron(process.env.STORAGE_RETENTION_CRON || '0 5 1 * *', { name: 'storage-monitor-retention' })
  async scheduledRetention(): Promise<void> {
    if (this.enabled()) await this.scheduled(true)
  }

  private async scheduled(checkOrphans: boolean): Promise<void> {
    try {
      await this.run({ trigger: 'scheduled', checkOrphans })
    } catch (error) {
      this.logger.error(`Storage monitor failed: ${(error as Error).message}`)
    }
  }

  /** La tarea programada no tiene petición: se eleva a plataforma solo para estas consultas. */
  private asPlatform<T>(work: () => Promise<T>): Promise<T> {
    return logContextStorage.run({ tenantId: '', isPlatformAdmin: true } as never, work)
  }

  async run(options: { trigger: 'scheduled' | 'manual'; checkOrphans: boolean; requestedBy?: string }): Promise<StorageMonitorRunDto> {
    if (this.running) throw new ConflictException('A storage check is already running')
    this.running = true
    const started = Date.now()
    try {
      return await this.asPlatform(async () => {
        const thresholds = readThresholds(key => this.configService.get<string>(key))
        let metrics: UsageMetric[] = []
        let orphanCount: number | null = null
        let folders: Array<{ folder: string; count: number }> = []
        const errors: string[] = []

        try {
          metrics = computeMetrics(await this.client.usage(), thresholds)
        } catch (error) {
          errors.push(`usage: ${String((error as Error).message ?? error)}`)
        }
        const tenants = await this.tenantTotals()
        if (options.checkOrphans) {
          try {
            const knownIds = await knownPublicIds(this.query)
            const orphans = findOrphans(await this.client.listPrivateIds(ORPHAN_PREFIX), knownIds)
            orphanCount = orphans.length
            folders = orphanFolders(orphans)
          } catch (error) {
            errors.push(`orphans: ${String((error as Error).message ?? error)}`)
          }
        }

        const alerts = buildAlerts(metrics, orphanCount, thresholds)
        const error = errors.length ? errors.join('; ').slice(0, 300) : null
        if (error)
          alerts.push({ kind: 'error', level: 'warning', message: 'No se pudo consultar el almacenamiento; revisar credenciales o conexión' })
        const status = error && metrics.length === 0 ? 'error' : overallStatus(alerts)
        for (const alert of alerts) this.logger.warn(`STORAGE ALERT (${alert.level}): ${alert.message}`)

        const [row]: RunRow[] = await this.dataSource.query(
          `INSERT INTO storage_monitor_runs
             (trigger, provider, status, orphans_checked, orphan_count, metrics, tenants, orphan_folders, alerts, error, duration_ms, requested_by)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11, $12)
           RETURNING *`,
          [
            options.trigger,
            this.client.provider,
            status,
            options.checkOrphans,
            orphanCount,
            JSON.stringify(metrics),
            JSON.stringify(tenants),
            JSON.stringify(folders),
            JSON.stringify(alerts),
            error,
            Date.now() - started,
            options.requestedBy ?? null
          ]
        )
        return this.toDto(row, thresholds)
      })
    } finally {
      this.running = false
    }
  }

  private async tenantTotals(): Promise<StorageTenantTotalsDto[]> {
    return tenantTotals(this.query, retentionYearsFrom(this.configService.get<string>('CLINICAL_RETENTION_YEARS')))
  }

  private readonly query: QueryRunner = (sql, params) => this.dataSource.query(sql, params)

  async latest(): Promise<StorageMonitorRunDto | null> {
    const [row]: RunRow[] = await this.dataSource.query('SELECT * FROM storage_monitor_runs ORDER BY ran_at DESC LIMIT 1')
    return row
      ? this.toDto(
          row,
          readThresholds(key => this.configService.get<string>(key))
        )
      : null
  }

  async history(limit = 30): Promise<StorageMonitorRunDto[]> {
    const rows: RunRow[] = await this.dataSource.query('SELECT * FROM storage_monitor_runs ORDER BY ran_at DESC LIMIT $1', [
      Math.min(Math.max(limit, 1), 100)
    ])
    const thresholds = readThresholds(key => this.configService.get<string>(key))
    return rows.map(row => this.toDto(row, thresholds))
  }

  private toDto(row: RunRow, thresholds: ReturnType<typeof readThresholds>): StorageMonitorRunDto {
    return {
      id: row.id,
      ranAt: row.ran_at,
      trigger: row.trigger,
      provider: row.provider,
      status: row.status,
      orphansChecked: row.orphans_checked,
      orphanCount: row.orphan_count,
      metrics: row.metrics,
      tenants: row.tenants,
      orphanFolders: row.orphan_folders,
      alerts: row.alerts,
      error: row.error,
      durationMs: row.duration_ms,
      scheduleEnabled: this.enabled(),
      warnPct: thresholds.warnPct,
      criticalPct: thresholds.criticalPct
    }
  }
}
