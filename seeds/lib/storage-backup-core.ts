/**
 * Núcleo del respaldo de archivos clínicos (sin base de datos ni proveedor concreto, para poder probarlo).
 * Lo usan `seeds/storage-backup.ts` (respaldo) y `seeds/storage-restore-check.ts` (verificación / restauración).
 *
 * Estructura del respaldo:
 *   <out>/files/<tenant_id>/<tabla>/<id>.<format>[.enc]   ← el archivo (cifrado con AES-256-GCM si termina en .enc)
 *   <out>/manifest.jsonl                                  ← una línea JSON por archivo (sin nombres de pacientes)
 * Nunca borra ni modifica nada en el origen: solo llama a `openDownload`.
 *
 * Las filas llegan por páginas (`BackupRowSource`, keyset en el script) y se descargan con concurrencia limitada.
 * Solo el manifiesto (entradas pequeñas, sin contenido) se mantiene en memoria; se escribe atómicamente al final.
 */
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, promises as fs } from 'fs'
import { dirname, join } from 'path'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import type { FileStorageService } from 'src/common/storage/file-storage.service'
import { createDecryptStream, createEncryptStream, readEncryptedHeader } from './backup-crypto'

export { loadEncryptionKey } from './backup-crypto'

export type BackupTable = 'patient_documents' | 'attachments'

/** Fila leída de la base. `patient_id` es un UUID; nunca se leen nombres ni documentos de identidad. */
export interface BackupSourceRow {
  id: string
  table: BackupTable
  tenant_id: string
  patient_id: string | null
  public_id: string
  resource_type: string
  format: string
  mime_type: string
  size_bytes: number
  checksum_sha256: string
  created_at: string | Date
  /** 'vigente' | 'anulado' | 'orden cancelada': se respaldan todos. */
  state: string
}

export interface ManifestEntry {
  id: string
  table: BackupTable
  tenant_id: string
  patient_id: string | null
  public_id: string
  resource_type: string
  format: string
  mime_type: string
  size_bytes: number
  /** SHA-256 del archivo ORIGINAL (el de la base). */
  checksum_sha256: string
  created_at: string
  state: string
  /** Ruta relativa dentro del respaldo. */
  path: string
  backed_up_at: string
  /** Presentes solo si el archivo está cifrado: SHA-256 del archivo cifrado tal como está en disco. */
  encrypted?: boolean
  encrypted_sha256?: string
}

/** Fuente de filas por páginas (async iterable de lotes). Un arreglo también sirve (pruebas, respaldos pequeños). */
export type BackupRowSource = AsyncIterable<BackupSourceRow[]> | BackupSourceRow[]

export interface BackupOptions {
  outDir: string
  dryRun?: boolean
  /** Descargas simultáneas (por defecto 4). */
  concurrency?: number
  /** Clave AES-256 (32 bytes). Si se da, cada archivo se guarda cifrado (`.enc`). */
  encryptionKey?: Buffer
  log?: (line: string) => void
}

export interface BackupReport {
  total: number
  copied: number
  skipped: number
  checksumErrors: number
  downloadErrors: number
  /** Ids con problema (sin datos del paciente). Se guardan como máximo 1000. */
  failures: { id: string; table: BackupTable; reason: string }[]
}

export const MANIFEST = 'manifest.jsonl'
export const ENC_EXT = '.enc'
const MAX_FAILURES = 1000

const SAFE = /^[A-Za-z0-9_-]+$/

/** Ruta relativa del archivo dentro del respaldo. Solo usa ids (UUID) y el formato, nunca el nombre original. */
export function backupPath(row: Pick<BackupSourceRow, 'tenant_id' | 'table' | 'id' | 'format'>, encrypted = false): string {
  for (const part of [row.tenant_id, row.id]) if (!SAFE.test(part)) throw new Error(`Identificador no válido: ${part}`)
  const ext = SAFE.test(row.format ?? '') ? `.${row.format.toLowerCase()}` : ''
  return join('files', row.tenant_id, row.table, `${row.id}${ext}${encrypted ? ENC_EXT : ''}`)
}

export async function sha256OfFile(path: string): Promise<string | null> {
  try {
    const hash = createHash('sha256')
    await pipeline(createReadStream(path), hash)
    return hash.digest('hex')
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  }
}

/** Lee el manifiesto línea a línea (sin cargar el texto completo). */
async function readManifest(outDir: string): Promise<Map<string, ManifestEntry>> {
  const map = new Map<string, ManifestEntry>()
  for await (const entry of iterateManifest(outDir)) map.set(`${entry.table}:${entry.id}`, entry)
  return map
}

export async function* iterateManifest(outDir: string): AsyncGenerator<ManifestEntry> {
  let stream: Readable
  try {
    await fs.access(join(outDir, MANIFEST))
    stream = createReadStream(join(outDir, MANIFEST), { encoding: 'utf8' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return
    throw error
  }
  const { createInterface } = await import('readline')
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
    if (line.trim()) yield JSON.parse(line) as ManifestEntry
  }
}

export async function loadManifest(outDir: string): Promise<ManifestEntry[]> {
  return [...(await readManifest(outDir)).values()]
}

/** Escribe el manifiesto completo en un `.tmp` y lo renombra (atómico). Lo llama un solo hilo lógico al final. */
async function writeManifest(outDir: string, manifest: Map<string, ManifestEntry>): Promise<void> {
  await fs.mkdir(outDir, { recursive: true })
  const tmp = join(outDir, `${MANIFEST}.tmp`)
  const out = createWriteStream(tmp, { mode: 0o600 })
  await pipeline(
    Readable.from(
      (function* () {
        for (const e of manifest.values()) yield `${JSON.stringify(e)}\n`
      })()
    ),
    out
  )
  await fs.rename(tmp, join(outDir, MANIFEST))
}

const hashing = (hash: ReturnType<typeof createHash>): Transform =>
  new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk)
      cb(null, chunk)
    }
  })

/**
 * Descarga a un `.partial`, calcula el SHA-256 del original mientras escribe (y del cifrado si aplica) y solo lo
 * renombra si el original coincide con la base.
 */
async function downloadVerified(
  storage: FileStorageService,
  row: BackupSourceRow,
  target: string,
  key: Buffer | undefined,
  aad: string
): Promise<{ result: 'ok'; encryptedSha?: string } | { result: 'mismatch' }> {
  await fs.mkdir(dirname(target), { recursive: true })
  const partial = `${target}.partial`
  const plainHash = createHash('sha256')
  const encHash = createHash('sha256')
  try {
    const source: Readable = await storage.openDownload(row.public_id, row.format, row.resource_type)
    const sink = createWriteStream(partial, { mode: 0o600 })
    if (key) await pipeline(source, hashing(plainHash), createEncryptStream(key, aad), hashing(encHash), sink)
    else await pipeline(source, hashing(plainHash), sink)
  } catch (error) {
    await fs.rm(partial, { force: true })
    throw error
  }
  if (plainHash.digest('hex') !== row.checksum_sha256.trim().toLowerCase()) {
    await fs.rm(partial, { force: true })
    return { result: 'mismatch' }
  }
  await fs.rename(partial, target)
  return { result: 'ok', encryptedSha: key ? encHash.digest('hex') : undefined }
}

/** Ejecuta `work` sobre `items` con como máximo `limit` tareas a la vez. */
export async function forEachLimit<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) await work(items[next++])
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
}

async function* pages(source: BackupRowSource): AsyncGenerator<BackupSourceRow[]> {
  if (Array.isArray(source)) {
    yield source
    return
  }
  for await (const page of source) yield page
}

/**
 * Respaldo incremental: si el archivo ya está en el respaldo con el mismo checksum, se salta.
 * Recorre la fuente página a página con `concurrency` descargas a la vez. El manifiesto (estado compartido) solo
 * se toca en memoria (JavaScript es de un hilo: no hay escrituras concurrentes) y se escribe completo y atómico al
 * final; conserva las entradas de corridas anteriores que no se tocaron (p. ej. otros hospitales con `--tenant`).
 */
export async function runBackup(source: BackupRowSource, storage: FileStorageService, options: BackupOptions): Promise<BackupReport> {
  const log = options.log ?? (() => undefined)
  const concurrency = options.concurrency ?? 4
  if (!(Number.isInteger(concurrency) && concurrency > 0)) throw new Error('concurrency debe ser un entero positivo')
  const key = options.encryptionKey
  const report: BackupReport = { total: 0, copied: 0, skipped: 0, checksumErrors: 0, downloadErrors: 0, failures: [] }
  const fail = (row: BackupSourceRow, reason: string): void => {
    if (report.failures.length < MAX_FAILURES) report.failures.push({ id: row.id, table: row.table, reason })
  }
  const manifest = await readManifest(options.outDir)
  const now = new Date().toISOString()

  const handle = async (row: BackupSourceRow): Promise<void> => {
    const plainRel = backupPath(row)
    const rel = key ? backupPath(row, true) : plainRel
    const abs = join(options.outDir, rel)
    const mapKey = `${row.table}:${row.id}`
    const expected = row.checksum_sha256.trim().toLowerCase()
    const previous = manifest.get(mapKey)
    const entry: ManifestEntry = {
      id: row.id,
      table: row.table,
      tenant_id: row.tenant_id,
      patient_id: row.patient_id,
      public_id: row.public_id,
      resource_type: row.resource_type,
      format: row.format,
      mime_type: row.mime_type,
      size_bytes: Number(row.size_bytes),
      checksum_sha256: expected,
      created_at: new Date(row.created_at).toISOString(),
      state: row.state,
      path: rel,
      backed_up_at: now
    }

    // ¿Ya está? Sin cifrar: el SHA del archivo es el de la base. Cifrado: el manifiesto dice que el original tenía el
    // checksum de la base y el archivo cifrado en disco sigue íntegro (no hace falta descifrar).
    const already = key
      ? previous?.encrypted === true &&
        previous.path === rel &&
        previous.checksum_sha256 === expected &&
        !!previous.encrypted_sha256 &&
        (await sha256OfFile(abs)) === previous.encrypted_sha256
      : (await sha256OfFile(abs)) === expected
    if (already) {
      report.skipped++
      entry.backed_up_at = previous?.backed_up_at ?? now
      if (key) Object.assign(entry, { encrypted: true, encrypted_sha256: previous?.encrypted_sha256 })
      manifest.set(mapKey, entry) // el estado (p. ej. anulado) puede haber cambiado
      return
    }
    if (options.dryRun) {
      report.copied++
      log(`[simulación] copiaría ${row.table}/${row.id}`)
      return
    }
    try {
      const result = await downloadVerified(storage, row, abs, key, rel)
      if (result.result === 'mismatch') {
        report.checksumErrors++
        fail(row, 'checksum distinto al registrado')
        log(`ERROR checksum: ${row.table}/${row.id}`)
        return
      }
      if (key) {
        Object.assign(entry, { encrypted: true, encrypted_sha256: result.encryptedSha })
        await fs.rm(join(options.outDir, plainRel), { force: true }) // no dejar la copia en claro de una corrida previa
      }
      report.copied++
      manifest.set(mapKey, entry)
    } catch (error) {
      report.downloadErrors++
      fail(row, `descarga falló: ${String((error as Error)?.message ?? error).slice(0, 120)}`)
      log(`ERROR descarga: ${row.table}/${row.id}`)
    }
  }

  for await (const page of pages(source)) {
    report.total += page.length
    await forEachLimit(page, concurrency, handle)
  }

  if (!options.dryRun) await writeManifest(options.outDir, manifest)
  return report
}

export type PageRow = BackupSourceRow & { cursor_ts: string }

/** Páginas de filas por keyset. Solo hay una página en memoria a la vez. */
export async function* keysetPages(
  query: (params: unknown[]) => Promise<PageRow[]>,
  opts: { tenant: string | null; pageSize: number; limit: number | null }
): AsyncGenerator<BackupSourceRow[]> {
  let cursor: [string, string, string] | null = null
  let remaining = opts.limit ?? Infinity
  while (remaining > 0) {
    const rows: PageRow[] = await query([
      opts.tenant,
      cursor?.[0] ?? null,
      cursor?.[1] ?? null,
      cursor?.[2] ?? null,
      Math.min(opts.pageSize, remaining)
    ])
    if (!rows.length) return
    const last = rows[rows.length - 1]
    cursor = [last.cursor_ts, last.id, last.table]
    remaining -= rows.length
    yield rows
    if (rows.length < opts.pageSize) return
  }
}

export interface VerifyReport {
  total: number
  ok: number
  encrypted: number
  missing: string[]
  corrupted: string[]
  /** Archivos en `files/` que no figuran en el manifiesto. */
  extra: string[]
}

async function listFiles(dir: string, base = dir): Promise<string[]> {
  let entries: import('fs').Dirent[] = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return []
    throw error
  }
  const out: string[] = []
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory()) out.push(...(await listFiles(full, base)))
    else out.push(full.slice(base.length + 1))
  }
  return out
}

/** Abre el archivo del respaldo ya en claro (descifra si está cifrado; la etiqueta GCM se valida al final). */
export async function openBackupFile(outDir: string, entry: ManifestEntry, key?: Buffer): Promise<Readable> {
  const abs = join(outDir, entry.path)
  if (!entry.encrypted) return createReadStream(abs)
  if (!key) throw new Error('El respaldo está cifrado: falta BACKUP_ENCRYPTION_KEY')
  const header = await readEncryptedHeader(abs)
  const body = header.bodyEnd > header.bodyStart ? createReadStream(abs, { start: header.bodyStart, end: header.bodyEnd - 1 }) : Readable.from([])
  const decrypt = createDecryptStream(key, header, entry.path)
  body.on('error', error => decrypt.destroy(error))
  return body.pipe(decrypt)
}

async function sha256OfStream(stream: Readable): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(stream, hash)
  return hash.digest('hex')
}

/** Asegura que haya clave si el respaldo tiene archivos cifrados. Error claro, sin imprimir nada de la clave. */
export async function requireKeyIfEncrypted(outDir: string, key?: Buffer): Promise<void> {
  if (key) return
  for await (const e of iterateManifest(outDir))
    if (e.encrypted) throw new Error('El respaldo tiene archivos cifrados y no se definió BACKUP_ENCRYPTION_KEY (base64 de 32 bytes)')
}

/**
 * Compara el respaldo contra su manifiesto: cada archivo debe existir y tener el checksum registrado.
 * Cifrados: se comprueba el SHA del cifrado y, descifrando en flujo, el SHA del original y la etiqueta GCM.
 */
export async function verifyBackup(outDir: string, options: { key?: Buffer; concurrency?: number } = {}): Promise<VerifyReport> {
  await requireKeyIfEncrypted(outDir, options.key)
  const entries = await loadManifest(outDir)
  const report: VerifyReport = { total: entries.length, ok: 0, encrypted: 0, missing: [], corrupted: [], extra: [] }
  const known = new Set<string>()
  for (const e of entries) known.add(e.path)
  await forEachLimit(entries, options.concurrency ?? 4, async e => {
    const actual = await sha256OfFile(join(outDir, e.path))
    if (actual === null) return void report.missing.push(e.path)
    if (!e.encrypted) return void (actual === e.checksum_sha256 ? report.ok++ : report.corrupted.push(e.path))
    if (actual !== e.encrypted_sha256) return void report.corrupted.push(e.path)
    try {
      if ((await sha256OfStream(await openBackupFile(outDir, e, options.key))) !== e.checksum_sha256) return void report.corrupted.push(e.path)
      report.ok++
      report.encrypted++
    } catch {
      report.corrupted.push(e.path) // etiqueta GCM inválida (clave equivocada o archivo alterado)
    }
  })
  for (const rel of await listFiles(join(outDir, 'files'))) {
    const path = join('files', rel)
    if (!known.has(path)) report.extra.push(path)
  }
  report.missing.sort()
  report.corrupted.sort()
  return report
}

/** Destino de una migración: debe poder guardar un archivo con un public_id EXACTO (no generar uno nuevo). */
export interface MigrationTarget {
  putExact(publicId: string, resourceType: string, format: string, buffer: Buffer): Promise<void>
  exists(publicId: string, resourceType: string, format: string): Promise<boolean>
}

export interface MigrationReport {
  total: number
  uploaded: number
  skipped: number
  failed: string[]
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const c of stream) chunks.push(c as Buffer)
  return Buffer.concat(chunks)
}

/**
 * Sube cada archivo del respaldo al nuevo proveedor con el MISMO public_id, de modo que la base no cambia.
 * Descifra si hace falta y verifica el checksum del original antes de subir. Idempotente: salta lo que ya existe.
 */
export async function migrateFromBackup(
  outDir: string,
  target: MigrationTarget,
  options: { dryRun?: boolean; key?: Buffer } = {}
): Promise<MigrationReport> {
  await requireKeyIfEncrypted(outDir, options.key)
  const report: MigrationReport = { total: 0, uploaded: 0, skipped: 0, failed: [] }
  for (const e of (await readManifest(outDir)).values()) {
    report.total++
    try {
      if (await target.exists(e.public_id, e.resource_type, e.format)) {
        report.skipped++
        continue
      }
      const buffer = await readAll(await openBackupFile(outDir, e, options.key))
      if (createHash('sha256').update(buffer).digest('hex') !== e.checksum_sha256) {
        report.failed.push(`${e.table}/${e.id}: checksum del respaldo no coincide`)
        continue
      }
      if (!options.dryRun) await target.putExact(e.public_id, e.resource_type, e.format, buffer)
      report.uploaded++
    } catch (error) {
      report.failed.push(`${e.table}/${e.id}: ${String((error as Error)?.message ?? error).slice(0, 120)}`)
    }
  }
  return report
}

/**
 * Restaura en claro a un directorio (misma estructura, sin `.enc`), verificando el SHA-256 del original y la
 * etiqueta GCM. Escribe a `.partial` y renombra solo si todo coincide. No sobrescribe.
 */
export async function decryptBackupTo(outDir: string, destDir: string, key?: Buffer): Promise<{ total: number; written: number; failed: string[] }> {
  await requireKeyIfEncrypted(outDir, key)
  const report = { total: 0, written: 0, failed: [] as string[] }
  for await (const e of iterateManifest(outDir)) {
    report.total++
    const rel = e.encrypted ? e.path.slice(0, -ENC_EXT.length) : e.path
    const dest = join(destDir, rel)
    const partial = `${dest}.partial`
    try {
      await fs.mkdir(dirname(dest), { recursive: true })
      const hash = createHash('sha256')
      await pipeline(await openBackupFile(outDir, e, key), hashing(hash), createWriteStream(partial, { flags: 'wx', mode: 0o600 }))
      if (hash.digest('hex') !== e.checksum_sha256) throw new Error('checksum del original no coincide')
      await fs.link(partial, dest) // falla si ya existe: nunca sobrescribe
      await fs.rm(partial)
      report.written++
    } catch (error) {
      await fs.rm(partial, { force: true })
      report.failed.push(`${e.table}/${e.id}: ${String((error as Error)?.message ?? error).slice(0, 120)}`)
    }
  }
  return report
}
