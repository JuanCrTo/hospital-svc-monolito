import { Logger } from '@nestjs/common'
import { v2 as cloudinary } from 'cloudinary'

/** Lo que el monitoreo necesita del proveedor de archivos (solo lectura). */
export interface ProviderUsage {
  plan: string | null
  lastUpdated: string | null
  credits: { usage: number; limit: number | null; usedPercent: number | null } | null
  storageBytes: number | null
  storageLimitBytes: number | null
  storageCredits: number | null
  bandwidthBytes: number | null
  bandwidthLimitBytes: number | null
  bandwidthCredits: number | null
  resources: number | null
}

export abstract class StorageUsageClient {
  abstract readonly provider: string
  abstract usage(): Promise<ProviderUsage>
  /** public_id de todos los archivos privados bajo `prefix` (paginado). */
  abstract listPrivateIds(prefix: string): Promise<string[]>
}

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

type UsageBucket = { usage?: number; limit?: number; used_percent?: number; credits_usage?: number } | undefined

/** Traduce la respuesta de `cloudinary.api.usage()`: planes por créditos (limit en `credits`) o por cuota (limit en cada rubro). */
export function mapCloudinaryUsage(raw: Record<string, unknown>): ProviderUsage {
  const credits = raw.credits as UsageBucket
  const storage = raw.storage as UsageBucket
  const bandwidth = raw.bandwidth as UsageBucket
  return {
    plan: typeof raw.plan === 'string' ? raw.plan : null,
    lastUpdated: typeof raw.last_updated === 'string' ? raw.last_updated : null,
    credits:
      credits && num(credits.usage) !== null ? { usage: credits.usage!, limit: num(credits.limit), usedPercent: num(credits.used_percent) } : null,
    storageBytes: num(storage?.usage),
    storageLimitBytes: num(storage?.limit),
    storageCredits: num(storage?.credits_usage),
    bandwidthBytes: num(bandwidth?.usage),
    bandwidthLimitBytes: num(bandwidth?.limit),
    bandwidthCredits: num(bandwidth?.credits_usage),
    resources: num(raw.resources)
  }
}

export class CloudinaryUsageClient extends StorageUsageClient {
  readonly provider = 'cloudinary'

  constructor(env: (key: string) => string | undefined) {
    super()
    cloudinary.config({
      cloud_name: env('CLOUDINARY_CLOUD_NAME'),
      api_key: env('CLOUDINARY_API_KEY'),
      api_secret: env('CLOUDINARY_API_SECRET'),
      secure: true
    })
  }

  async usage(): Promise<ProviderUsage> {
    return mapCloudinaryUsage((await cloudinary.api.usage()) as Record<string, unknown>)
  }

  async listPrivateIds(prefix: string): Promise<string[]> {
    const ids: string[] = []
    for (const resourceType of ['image', 'raw', 'video']) {
      let cursor: string | undefined
      do {
        const page = await cloudinary.api.resources({ type: 'private', resource_type: resourceType, prefix, max_results: 500, next_cursor: cursor })
        for (const r of page.resources as { public_id: string }[]) ids.push(r.public_id)
        cursor = page.next_cursor
      } while (cursor)
    }
    return ids
  }
}

/**
 * Cliente falso SOLO para pruebas (`STORAGE_USAGE_DRIVER=fake`, rechazado en producción). Valores por entorno:
 * STORAGE_FAKE_CREDITS_USAGE / _LIMIT, STORAGE_FAKE_STORAGE_BYTES / _LIMIT_BYTES, STORAGE_FAKE_BANDWIDTH_BYTES / _LIMIT_BYTES,
 * STORAGE_FAKE_ORPHANS (cantidad de archivos sin registro bajo hospital/fake-orphans/), STORAGE_FAKE_FAIL=true (simula caída).
 * Se leen en cada llamada para que una prueba pueda cambiarlos sin reiniciar.
 */
export class FakeUsageClient extends StorageUsageClient {
  readonly provider = 'fake'

  constructor(private readonly env: (key: string) => string | undefined) {
    super()
  }

  private n(key: string): number | null {
    const value = this.env(key)
    return value === undefined || value === '' ? null : Number(value)
  }

  async usage(): Promise<ProviderUsage> {
    if (this.env('STORAGE_FAKE_FAIL') === 'true') throw new Error('Fake provider unavailable')
    const creditsUsage = this.n('STORAGE_FAKE_CREDITS_USAGE')
    return mapCloudinaryUsage({
      plan: 'Fake',
      last_updated: new Date().toISOString().slice(0, 10),
      credits: creditsUsage === null ? undefined : { usage: creditsUsage, limit: this.n('STORAGE_FAKE_CREDITS_LIMIT') ?? undefined },
      storage: { usage: this.n('STORAGE_FAKE_STORAGE_BYTES') ?? 0, limit: this.n('STORAGE_FAKE_STORAGE_LIMIT_BYTES') ?? undefined },
      bandwidth: { usage: this.n('STORAGE_FAKE_BANDWIDTH_BYTES') ?? 0, limit: this.n('STORAGE_FAKE_BANDWIDTH_LIMIT_BYTES') ?? undefined },
      resources: 0
    })
  }

  async listPrivateIds(prefix: string): Promise<string[]> {
    const count = this.n('STORAGE_FAKE_ORPHANS') ?? 0
    return Array.from({ length: count }, (_, i) => `${prefix}fake-orphans/orphan-${i}`)
  }
}

export function createStorageUsageClient(env: (key: string) => string | undefined): StorageUsageClient {
  if (env('STORAGE_USAGE_DRIVER') !== 'fake') return new CloudinaryUsageClient(env)
  if (env('NODE_ENV') === 'production') throw new Error('STORAGE_USAGE_DRIVER=fake is not allowed in production')
  new Logger('StorageMonitor').warn('STORAGE_USAGE_DRIVER=fake: storage usage is simulated (tests only)')
  return new FakeUsageClient(env)
}
