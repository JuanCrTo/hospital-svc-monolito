import { FakeUsageClient, mapCloudinaryUsage } from './storage-usage.client'
import { buildAlerts, computeMetrics, levelFor, orphanFolders, overallStatus, readThresholds } from './storage-monitor.util'

const fake = (env: Record<string, string>) => new FakeUsageClient(key => env[key])
const thresholds = (env: Record<string, string> = {}) => readThresholds(key => env[key])

describe('storage monitor thresholds', () => {
  it('uses 80/95 by default and orders swapped values', () => {
    expect(thresholds()).toMatchObject({ warnPct: 80, criticalPct: 95, storageQuotaBytes: null })
    expect(thresholds({ STORAGE_USAGE_WARN_PCT: '90', STORAGE_USAGE_CRITICAL_PCT: '70' })).toMatchObject({ warnPct: 70, criticalPct: 90 })
    expect(thresholds({ STORAGE_USAGE_WARN_PCT: 'abc' }).warnPct).toBe(80)
  })

  it('classifies levels at the boundaries', () => {
    const t = thresholds()
    expect([levelFor(null, t), levelFor(79.99, t), levelFor(80, t), levelFor(94.99, t), levelFor(95, t)]).toEqual([
      'ok',
      'ok',
      'warning',
      'warning',
      'critical'
    ])
  })

  it('credits plan: percent from provider, no alert when below threshold', async () => {
    const usage = await fake({ STORAGE_FAKE_CREDITS_USAGE: '10', STORAGE_FAKE_CREDITS_LIMIT: '25', STORAGE_FAKE_STORAGE_BYTES: '1000' }).usage()
    const metrics = computeMetrics(usage, thresholds())
    expect(metrics.find(m => m.key === 'credits')).toMatchObject({ percent: 40, level: 'ok', limitSource: 'provider' })
    expect(metrics.find(m => m.key === 'storage')).toMatchObject({ percent: null, level: 'ok', limitSource: null })
    expect(buildAlerts(metrics, 0, thresholds())).toEqual([])
  })

  it('config quota applies when the provider has no per-item limit', async () => {
    const t = thresholds({ STORAGE_QUOTA_BYTES: '1000', STORAGE_BANDWIDTH_QUOTA_BYTES: '200' })
    const usage = await fake({ STORAGE_FAKE_STORAGE_BYTES: '850', STORAGE_FAKE_BANDWIDTH_BYTES: '199' }).usage()
    const metrics = computeMetrics(usage, t)
    expect(metrics.find(m => m.key === 'storage')).toMatchObject({ percent: 85, level: 'warning', limitSource: 'config' })
    expect(metrics.find(m => m.key === 'bandwidth')).toMatchObject({ percent: 99.5, level: 'critical' })
    const alerts = buildAlerts(metrics, 3, t)
    expect(alerts.map(a => `${a.kind}:${a.level}`)).toEqual(['quota:warning', 'quota:critical', 'orphans:warning'])
    expect(overallStatus(alerts)).toBe('critical')
  })

  it('provider limit wins over the configured quota', async () => {
    const usage = await fake({ STORAGE_FAKE_STORAGE_BYTES: '50', STORAGE_FAKE_STORAGE_LIMIT_BYTES: '100' }).usage()
    expect(computeMetrics(usage, thresholds({ STORAGE_QUOTA_BYTES: '55' }))[0]).toMatchObject({ percent: 50, limitSource: 'provider', level: 'ok' })
  })

  it('maps the real Cloudinary credits-plan response shape', () => {
    const mapped = mapCloudinaryUsage({
      plan: 'Free',
      last_updated: '2026-11-20',
      storage: { usage: 1, credits_usage: 0 },
      bandwidth: { usage: 2, credits_usage: 0 },
      credits: { usage: 23.9, limit: 25, used_percent: 95.6 },
      resources: 4
    })
    const metrics = computeMetrics(mapped, thresholds())
    expect(metrics[0]).toMatchObject({ key: 'credits', percent: 95.6, level: 'critical' })
    expect(mapped.resources).toBe(4)
  })

  it('fake client lists orphans and can fail', async () => {
    expect(await fake({ STORAGE_FAKE_ORPHANS: '2' }).listPrivateIds('hospital/')).toHaveLength(2)
    await expect(fake({ STORAGE_FAKE_FAIL: 'true' }).usage()).rejects.toThrow()
  })

  it('groups orphans by hospital folder without exposing full ids', () => {
    expect(orphanFolders(['hospital/t1/patients/p1/a', 'hospital/t1/patients/p2/b', 'hospital/t2/x'])).toEqual([
      { folder: 'hospital/t1', count: 2 },
      { folder: 'hospital/t2', count: 1 }
    ])
  })
})
