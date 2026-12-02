/**
 * Pruebas del respaldo de archivos (sin Cloudinary ni base): origen = MemoryFileStorageService / LocalFileStorageService.
 *   npx jest --rootDir . seeds/lib/storage-backup-core.spec.ts
 */
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { MemoryFileStorageService } from '../../src/common/storage/memory-file-storage.service'
import { LocalFileStorageService } from '../../src/common/storage/local-file-storage.service'
import { randomBytes } from 'crypto'
import { Readable } from 'stream'
import { FileStorageService } from '../../src/common/storage/file-storage.service'
import {
  BackupSourceRow,
  MANIFEST,
  PageRow,
  backupPath,
  decryptBackupTo,
  keysetPages,
  loadEncryptionKey,
  loadManifest,
  migrateFromBackup,
  runBackup,
  verifyBackup
} from './storage-backup-core'

const TENANT = '11111111-1111-4111-8111-111111111111'
const PATIENT = '22222222-2222-4222-8222-222222222222'
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

let out: string
let storage: MemoryFileStorageService
let rows: BackupSourceRow[]

async function row(id: string, content: string, extra: Partial<BackupSourceRow> = {}): Promise<BackupSourceRow> {
  const buffer = Buffer.from(content)
  const stored = await storage.store({ buffer, originalName: 'Juan Perez cedula.pdf', folder: `hospital/${TENANT}/patients/${PATIENT}` })
  return {
    id,
    table: 'patient_documents',
    tenant_id: TENANT,
    patient_id: PATIENT,
    public_id: stored.publicId,
    resource_type: stored.resourceType,
    format: stored.format,
    mime_type: 'application/pdf',
    size_bytes: buffer.length,
    checksum_sha256: sha(buffer),
    created_at: new Date('2026-01-01T00:00:00Z'),
    state: 'vigente',
    ...extra
  }
}

beforeEach(async () => {
  out = await fs.mkdtemp(join(tmpdir(), 'his-backup-'))
  storage = new MemoryFileStorageService()
  rows = [
    await row('aaaaaaaa-0000-4000-8000-000000000001', '%PDF-1.4 uno'),
    await row('aaaaaaaa-0000-4000-8000-000000000002', '%PDF-1.4 dos', { state: 'anulado' }),
    await row('aaaaaaaa-0000-4000-8000-000000000003', 'imagen', { table: 'attachments', format: 'png', state: 'orden cancelada' })
  ]
})
afterEach(() => fs.rm(out, { recursive: true, force: true }))

describe('runBackup', () => {
  it('copia todo (incluidos anulados y cancelados), verifica el checksum y escribe el manifiesto sin nombres', async () => {
    const r = await runBackup(rows, storage, { outDir: out })
    expect(r).toMatchObject({ total: 3, copied: 3, skipped: 0, checksumErrors: 0, downloadErrors: 0 })
    for (const x of rows) expect(sha(await fs.readFile(join(out, backupPath(x))))).toBe(x.checksum_sha256)

    const text = await fs.readFile(join(out, MANIFEST), 'utf8')
    expect(text.trim().split('\n')).toHaveLength(3)
    expect(text).not.toMatch(/Juan|Perez|cedula/)
    const m = await loadManifest(out)
    expect(m.map(e => e.state).sort()).toEqual(['anulado', 'orden cancelada', 'vigente'])
    expect(m.find(e => e.id === rows[0].id)).toMatchObject({
      tenant_id: TENANT,
      patient_id: PATIENT,
      public_id: rows[0].public_id,
      size_bytes: rows[0].size_bytes
    })
  })

  it('es incremental: la segunda corrida no descarga lo que ya está con el mismo checksum', async () => {
    await runBackup(rows, storage, { outDir: out })
    const spy = jest.spyOn(storage, 'openDownload')
    const r = await runBackup(rows, storage, { outDir: out })
    expect(r).toMatchObject({ copied: 0, skipped: 3 })
    expect(spy).not.toHaveBeenCalled()
    expect((await loadManifest(out)).length).toBe(3)
  })

  it('vuelve a copiar un archivo del respaldo que se dañó', async () => {
    await runBackup(rows, storage, { outDir: out })
    await fs.writeFile(join(out, backupPath(rows[0])), 'dañado')
    const r = await runBackup(rows, storage, { outDir: out })
    expect(r).toMatchObject({ copied: 1, skipped: 2 })
    expect(sha(await fs.readFile(join(out, backupPath(rows[0]))))).toBe(rows[0].checksum_sha256)
  })

  it('un checksum distinto al de la base es error y NO deja el archivo en el respaldo', async () => {
    rows[1].checksum_sha256 = 'f'.repeat(64)
    const r = await runBackup(rows, storage, { outDir: out })
    expect(r).toMatchObject({ copied: 2, checksumErrors: 1 })
    expect(r.failures[0]).toMatchObject({ id: rows[1].id, reason: 'checksum distinto al registrado' })
    await expect(fs.access(join(out, backupPath(rows[1])))).rejects.toThrow()
    await expect(fs.access(join(out, `${backupPath(rows[1])}.partial`))).rejects.toThrow()
    expect((await loadManifest(out)).map(e => e.id)).not.toContain(rows[1].id)
  })

  it('una descarga fallida se cuenta y el resto sigue', async () => {
    rows[0].public_id = 'no/existe'
    const r = await runBackup(rows, storage, { outDir: out })
    expect(r).toMatchObject({ copied: 2, downloadErrors: 1 })
  })

  it('--dry-run no escribe nada', async () => {
    const spy = jest.spyOn(storage, 'openDownload')
    const r = await runBackup(rows, storage, { outDir: out, dryRun: true })
    expect(r).toMatchObject({ copied: 3 })
    expect(spy).not.toHaveBeenCalled()
    expect(await fs.readdir(out)).toEqual([])
  })

  it('conserva en el manifiesto las entradas de otras corridas (p. ej. otro --tenant)', async () => {
    await runBackup([rows[0]], storage, { outDir: out })
    await runBackup([rows[1]], storage, { outDir: out })
    expect((await loadManifest(out)).length).toBe(2)
  })

  it('rechaza ids que escaparían del directorio', () => {
    expect(() => backupPath({ ...rows[0], id: '../../etc' })).toThrow()
  })
})

describe('verifyBackup y migración', () => {
  it('detecta faltantes, corruptos y sobrantes', async () => {
    await runBackup(rows, storage, { outDir: out })
    expect(await verifyBackup(out)).toMatchObject({ total: 3, ok: 3, missing: [], corrupted: [], extra: [] })
    await fs.rm(join(out, backupPath(rows[0])))
    await fs.writeFile(join(out, backupPath(rows[1])), 'x')
    await fs.writeFile(join(out, 'files', 'suelto.bin'), 'x')
    const v = await verifyBackup(out)
    expect(v.ok).toBe(1)
    expect(v.missing).toEqual([backupPath(rows[0])])
    expect(v.corrupted).toEqual([backupPath(rows[1])])
    expect(v.extra).toEqual([join('files', 'suelto.bin')])
  })

  it('migra al proveedor local con el MISMO public_id, es idempotente, y el nuevo proveedor sirve como origen', async () => {
    await runBackup(rows, storage, { outDir: out })
    const target = new LocalFileStorageService(join(out, '..', `${out.split('/').pop()}-dest`))
    try {
      expect(await migrateFromBackup(out, target, { dryRun: true })).toMatchObject({ uploaded: 3, failed: [] })
      expect(await target.exists(rows[0].public_id, rows[0].resource_type, rows[0].format)).toBe(false)
      expect(await migrateFromBackup(out, target)).toMatchObject({ total: 3, uploaded: 3, skipped: 0, failed: [] })
      expect(await migrateFromBackup(out, target)).toMatchObject({ uploaded: 0, skipped: 3 })

      // Respaldo desde el nuevo proveedor con las mismas filas (misma base): todo coincide.
      const out2 = await fs.mkdtemp(join(tmpdir(), 'his-backup2-'))
      try {
        expect(await runBackup(rows, target, { outDir: out2 })).toMatchObject({ copied: 3, checksumErrors: 0, downloadErrors: 0 })
      } finally {
        await fs.rm(out2, { recursive: true, force: true })
      }
    } finally {
      await fs.rm(join(out, '..', `${out.split('/').pop()}-dest`), { recursive: true, force: true })
    }
  })
})

describe('cifrado (--encrypt)', () => {
  const key = randomBytes(32)

  it('guarda .enc sin el texto en claro, registra ambos checksums, es incremental y se verifica/descifra con la clave', async () => {
    const r = await runBackup(rows, storage, { outDir: out, encryptionKey: key })
    expect(r).toMatchObject({ copied: 3, checksumErrors: 0 })
    const m = await loadManifest(out)
    for (const e of m) {
      expect(e).toMatchObject({ encrypted: true, path: expect.stringMatching(/\.enc$/) })
      expect(e.encrypted_sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(e.encrypted_sha256).not.toBe(e.checksum_sha256)
      const bytes = await fs.readFile(join(out, e.path))
      expect(bytes.toString('latin1')).not.toContain('%PDF')
    }
    // nonce aleatorio: el mismo contenido cifrado dos veces da bytes distintos
    const spy = jest.spyOn(storage, 'openDownload')
    expect(await runBackup(rows, storage, { outDir: out, encryptionKey: key })).toMatchObject({ copied: 0, skipped: 3 })
    expect(spy).not.toHaveBeenCalled()

    expect(await verifyBackup(out, { key })).toMatchObject({ total: 3, ok: 3, encrypted: 3, missing: [], corrupted: [], extra: [] })
    await expect(verifyBackup(out)).rejects.toThrow(/BACKUP_ENCRYPTION_KEY/)
    expect((await verifyBackup(out, { key: randomBytes(32) })).corrupted).toHaveLength(3)

    const plain = join(out, '..', `${out.split('/').pop()}-plain`)
    try {
      expect(await decryptBackupTo(out, plain, key)).toMatchObject({ total: 3, written: 3, failed: [] })
      for (const x of rows) expect(sha(await fs.readFile(join(plain, backupPath(x))))).toBe(x.checksum_sha256)
      expect((await decryptBackupTo(out, plain, key)).failed).toHaveLength(3) // nunca sobrescribe
    } finally {
      await fs.rm(plain, { recursive: true, force: true })
    }
  })

  it('detecta un byte alterado del cifrado y cambiar un archivo por otro (AAD = ruta)', async () => {
    await runBackup(rows, storage, { outDir: out, encryptionKey: key })
    const [a, b] = await loadManifest(out)
    const pa = join(out, a.path)
    const buf = await fs.readFile(pa)
    buf[buf.length - 20] ^= 1
    await fs.writeFile(pa, buf)
    await fs.copyFile(join(out, b.path), join(out, (await loadManifest(out))[2].path))
    const v = await verifyBackup(out, { key })
    expect(v.corrupted).toHaveLength(2)
    // la siguiente corrida repara lo dañado
    expect(await runBackup(rows, storage, { outDir: out, encryptionKey: key })).toMatchObject({ copied: 2, skipped: 1 })
    expect((await verifyBackup(out, { key })).ok).toBe(3)
  })

  it('pasar de sin cifrar a cifrado reemplaza la copia en claro; la migración descifra', async () => {
    await runBackup(rows, storage, { outDir: out })
    await runBackup(rows, storage, { outDir: out, encryptionKey: key })
    expect((await verifyBackup(out, { key })).extra).toEqual([])
    const dest = join(out, '..', `${out.split('/').pop()}-dest`)
    try {
      const target = new LocalFileStorageService(dest)
      await expect(migrateFromBackup(out, target)).rejects.toThrow(/BACKUP_ENCRYPTION_KEY/)
      expect(await migrateFromBackup(out, target, { key })).toMatchObject({ uploaded: 3, failed: [] })
      expect(await runBackup(rows, target, { outDir: join(dest, 'bk') })).toMatchObject({ copied: 3, checksumErrors: 0 })
    } finally {
      await fs.rm(dest, { recursive: true, force: true })
    }
  })

  it('loadEncryptionKey: error claro sin la clave o con longitud mala, sin imprimirla', () => {
    expect(loadEncryptionKey({})).toBeUndefined()
    expect(() => loadEncryptionKey({}, true)).toThrow(/Falta BACKUP_ENCRYPTION_KEY/)
    const short = Buffer.from('secreto-corto').toString('base64')
    let msg = ''
    try {
      loadEncryptionKey({ BACKUP_ENCRYPTION_KEY: short })
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg).toMatch(/32 bytes/)
    expect(msg).not.toContain(short)
    expect(() => loadEncryptionKey({ BACKUP_ENCRYPTION_KEY: 'no base64!' })).toThrow(/base64/)
    expect(loadEncryptionKey({ BACKUP_ENCRYPTION_KEY: key.toString('base64') })?.equals(key)).toBe(true)
  })
})

describe('paginación y concurrencia con miles de filas', () => {
  const N = 5000
  const content = (i: number): Buffer => Buffer.from(`archivo-${i}`)

  /** Proveedor sintético: genera el contenido a partir del public_id (no guarda nada) y mide la concurrencia. */
  class FakeStorage extends FileStorageService {
    active = 0
    peak = 0
    calls = 0
    async store(): Promise<never> {
      throw new Error('no')
    }
    async openDownload(publicId: string): Promise<Readable> {
      this.calls++
      this.active++
      this.peak = Math.max(this.peak, this.active)
      await new Promise(r => setImmediate(r))
      const s = Readable.from([content(Number(publicId.split('/').pop()))])
      s.on('close', () => this.active--)
      return s
    }
    protected async remove(): Promise<void> {}
  }

  /** "Base" falsa: genera las filas en orden (created_at, id) y responde la consulta keyset sin materializarlas. */
  const fakeRow = (i: number): PageRow => {
    const ts = new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 3) * 1000) // varias filas con el mismo created_at
    return {
      id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`,
      table: i % 2 ? 'attachments' : 'patient_documents',
      tenant_id: TENANT,
      patient_id: PATIENT,
      public_id: `hospital/x/${i}`,
      resource_type: 'raw',
      format: 'pdf',
      mime_type: 'application/pdf',
      size_bytes: content(i).length,
      checksum_sha256: sha(content(i)),
      created_at: ts,
      state: 'vigente',
      cursor_ts: ts.toISOString()
    }
  }
  const pageSizes: number[] = []
  const query = async ([, ts, id, table, limit]: unknown[]): Promise<PageRow[]> => {
    const out: PageRow[] = []
    for (let i = 0; i < N && out.length < (limit as number); i++) {
      const r = fakeRow(i)
      const key = [r.cursor_ts, r.id, r.table].join('|')
      if (ts !== null && !(key > [ts, id, table].join('|'))) continue
      out.push(r)
    }
    pageSizes.push(out.length)
    return out
  }

  it('recorre todas las filas por páginas (keyset, sin repetir ni saltar) con concurrencia acotada', async () => {
    pageSizes.length = 0
    const fake = new FakeStorage()
    const r = await runBackup(keysetPages(query, { tenant: null, pageSize: 400, limit: null }), fake, { outDir: out, concurrency: 7 })
    expect(r).toMatchObject({ total: N, copied: N, checksumErrors: 0, downloadErrors: 0 })
    expect(Math.max(...pageSizes)).toBe(400) // nunca más de una página en memoria
    expect(fake.peak).toBeLessThanOrEqual(7)
    expect(fake.peak).toBeGreaterThan(1)
    const m = await loadManifest(out)
    expect(m).toHaveLength(N)
    expect(new Set(m.map(e => e.id)).size).toBe(N)
    expect((await fs.readFile(join(out, MANIFEST), 'utf8')).trim().split('\n')).toHaveLength(N)

    const again = new FakeStorage()
    expect(await runBackup(keysetPages(query, { tenant: null, pageSize: 999, limit: null }), again, { outDir: out })).toMatchObject({
      skipped: N,
      copied: 0
    })
    expect(again.calls).toBe(0)
  }, 60000)

  it('--limit corta en el número pedido aunque no coincida con el tamaño de página', async () => {
    const r = await runBackup(keysetPages(query, { tenant: null, pageSize: 300, limit: 1000 }), new FakeStorage(), { outDir: out, concurrency: 4 })
    expect(r.total).toBe(1000)
    expect((await loadManifest(out)).length).toBe(1000)
  }, 60000)

  it('concurrencia 1 es secuencial y la concurrencia inválida se rechaza', async () => {
    const fake = new FakeStorage()
    await runBackup(keysetPages(query, { tenant: null, pageSize: 100, limit: 200 }), fake, { outDir: out, concurrency: 1 })
    expect(fake.peak).toBe(1)
    await expect(runBackup([], fake, { outDir: out, concurrency: 0 })).rejects.toThrow(/concurrency/)
  })
})
