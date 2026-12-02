/**
 * Respaldo de los archivos clínicos FUERA del proveedor (Cloudinary no es un respaldo clínico). Solo lee del origen.
 *
 *   npm run storage:backup -- --out /ruta/respaldo [--encrypt] [--concurrency 4] [--page-size 500]
 *                             [--dry-run] [--tenant <uuid>] [--limit n]
 *
 * Recorre `patient_documents` (incluidos anulados) y `attachments` (incluidas órdenes canceladas) POR PÁGINAS
 * (keyset por created_at, id; sin OFFSET), descarga cada archivo con `FileStorageService.openDownload` con
 * concurrencia limitada, verifica el `checksum_sha256` registrado y lo guarda en
 * `<out>/files/<hospital>/<tabla>/<id>.<formato>[.enc]` con un manifiesto `<out>/manifest.jsonl` (sin nombres).
 * `--encrypt`: AES-256-GCM con BACKUP_ENCRYPTION_KEY (base64, 32 bytes). Incremental. Código 2 si hubo errores.
 *
 * Proveedor de origen: Cloudinary (como el módulo), o `FILE_STORAGE_DRIVER=local FILE_STORAGE_LOCAL_ROOT=<dir>`
 * para el proveedor local (`LocalFileStorageService`). Guía: docs/respaldo-archivos.md
 */
import 'reflect-metadata'
import 'dotenv/config'
import { ConfigService } from '@nestjs/config'
import { DataSource } from 'typeorm'
import { buildTypeOrmOptions } from 'src/typeorm-config/typeorm.config'
import { logContextStorage } from 'src/common/logging/log-context.storage'
import { RlsService } from 'src/common/rls/rls.service'
import { FileStorageService } from 'src/common/storage/file-storage.service'
import { CloudinaryFileStorageService } from 'src/common/storage/cloudinary-file-storage.service'
import { LocalFileStorageService } from 'src/common/storage/local-file-storage.service'
import { keysetPages, loadEncryptionKey, runBackup } from './lib/storage-backup-core'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const asPlatform = <T>(work: () => Promise<T>): Promise<T> => logContextStorage.run({ tenantId: '', isPlatformAdmin: true } as never, work)

// Sin nombres: solo ids, metadatos técnicos y el estado. Keyset por (created_at, id, tabla): estable y sin OFFSET.
// `cursor_ts` es el created_at como texto para no perder los microsegundos de PostgreSQL (Date de JS solo tiene ms).
export const PAGE_SQL = `
SELECT f.*, f.created_at::text AS cursor_ts FROM (
  SELECT d.id, 'patient_documents' AS "table", d.tenant_id, d.patient_id, d.public_id, d.resource_type, d.format,
         d.mime_type, d.size_bytes, d.checksum_sha256, d.created_at,
         CASE WHEN d.deleted_at IS NULL THEN 'vigente' ELSE 'anulado' END AS state
    FROM patient_documents d
  UNION ALL
  SELECT a.id, 'attachments', a.tenant_id, o.patient_id, a.public_id, a.resource_type, a.format,
         a.mime_type, a.size_bytes, a.checksum_sha256, a.created_at,
         CASE WHEN o.status = 'cancelled' THEN 'orden cancelada' ELSE 'vigente' END
    FROM attachments a LEFT JOIN clinical_orders o ON o.id = a.order_id
) f
 WHERE ($1::uuid IS NULL OR f.tenant_id = $1::uuid)
   AND ($2::timestamptz IS NULL OR (f.created_at, f.id, f."table") > ($2::timestamptz, $3::uuid, $4::text))
 ORDER BY f.created_at, f.id, f."table"
 LIMIT $5`

export interface BackupArgs {
  out: string
  dryRun: boolean
  encrypt: boolean
  tenant: string | null
  limit: number | null
  concurrency: number
  pageSize: number
}

export function parseArgs(argv: string[]): BackupArgs {
  const value = (flag: string): string | undefined => {
    const i = argv.indexOf(flag)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const positive = (flag: string, fallback: number | null, max = 2147483647): number | null => {
    const raw = value(flag)
    if (raw === undefined) return fallback
    const n = Number(raw)
    if (!(Number.isInteger(n) && n > 0 && n <= max)) throw new Error(`${flag} debe ser un entero positivo (máx. ${max})`)
    return n
  }
  const out = value('--out')
  if (!out || out.startsWith('--')) throw new Error('Falta --out <directorio>')
  const tenant = value('--tenant') ?? null
  if (tenant && !UUID.test(tenant)) throw new Error('--tenant debe ser un UUID')
  return {
    out,
    dryRun: argv.includes('--dry-run'),
    encrypt: argv.includes('--encrypt'),
    tenant,
    limit: positive('--limit', null),
    concurrency: positive('--concurrency', 4, 64) as number,
    pageSize: positive('--page-size', 500, 10000) as number
  }
}

/** Instancia el proveedor igual que StorageModule (sin duplicar su lógica). La memoria no sirve aquí: vive en la API. */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): FileStorageService {
  const driver = env.FILE_STORAGE_DRIVER ?? 'cloudinary'
  if (driver === 'local') {
    if (!env.FILE_STORAGE_LOCAL_ROOT) throw new Error('FILE_STORAGE_LOCAL_ROOT es obligatorio con FILE_STORAGE_DRIVER=local')
    return new LocalFileStorageService(env.FILE_STORAGE_LOCAL_ROOT)
  }
  if (driver === 'memory')
    throw new Error('FILE_STORAGE_DRIVER=memory no se puede respaldar desde un script (la memoria vive en el proceso de la API)')
  return new CloudinaryFileStorageService(new ConfigService(env))
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const key = args.encrypt ? loadEncryptionKey(process.env, true) : undefined
  const storage = storageFromEnv()
  const ds = new DataSource({ ...buildTypeOrmOptions(k => process.env[k]), extra: { max: 2 } } as never)
  await ds.initialize()
  new RlsService(ds).onModuleInit()
  try {
    console.log(
      `${args.dryRun ? '[SIMULACIÓN] ' : ''}Respaldando en ${args.out} (${args.encrypt ? 'cifrado AES-256-GCM' : 'SIN cifrar'}, ` +
        `concurrencia ${args.concurrency}, páginas de ${args.pageSize}). El origen no se modifica.`
    )
    const pages = keysetPages(params => asPlatform(() => ds.query(PAGE_SQL, params)), args)
    const report = await runBackup(pages, storage, {
      outDir: args.out,
      dryRun: args.dryRun,
      concurrency: args.concurrency,
      encryptionKey: key,
      log: line => console.log(line)
    })
    console.log(
      `\nTotal: ${report.total} · ${args.dryRun ? 'por copiar' : 'copiados'}: ${report.copied} · saltados (ya respaldados): ${report.skipped}` +
        ` · errores de checksum: ${report.checksumErrors} · errores de descarga: ${report.downloadErrors}`
    )
    for (const f of report.failures.slice(0, 50)) console.log(`  - ${f.table}/${f.id}: ${f.reason}`)
    if (report.checksumErrors + report.downloadErrors > 0) process.exitCode = 2
  } finally {
    await ds.destroy()
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Error: ${error?.message ?? error}`)
    process.exit(1)
  })
}
