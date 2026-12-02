import { createHash } from 'crypto'
import { createReadStream, promises as fs } from 'fs'
import { extname, join, resolve, sep } from 'path'
import { Readable } from 'stream'
import { v4 as uuidv4 } from 'uuid'
import { FileStorageService } from './file-storage.service'
import { StoredFile, StoreFileInput } from './interfaces/file-storage.interface'

/**
 * ESQUELETO de proveedor alternativo: guarda los archivos en un directorio local (o un volumen montado: NFS, disco
 * cifrado, bucket montado). NO está registrado en `StorageModule`; sirve como modelo para migrar de proveedor
 * (ver `docs/respaldo-archivos.md`) y como destino de prueba de `seeds/storage-restore-check.ts --migrate`.
 *
 * Ruta: `<root>/<resourceType>/<publicId>.<format>`. `putExact` permite conservar el MISMO public_id al migrar.
 */
export class LocalFileStorageService extends FileStorageService {
  constructor(private readonly root: string) {
    super()
  }

  async store(input: StoreFileInput): Promise<StoredFile> {
    const publicId = `${input.folder}/${uuidv4()}`
    const format = extname(input.originalName).replace('.', '').toLowerCase() || 'bin'
    await this.putExact(publicId, 'raw', format, input.buffer)
    return {
      publicId,
      resourceType: 'raw',
      format,
      sizeBytes: input.buffer.length,
      checksumSha256: createHash('sha256').update(input.buffer).digest('hex')
    }
  }

  async openDownload(publicId: string, format: string, resourceType: string): Promise<Readable> {
    const path = this.pathOf(publicId, resourceType, format)
    await fs.access(path)
    return createReadStream(path)
  }

  /** Guarda con un public_id dado (migración). Nunca sobrescribe. */
  async putExact(publicId: string, resourceType: string, format: string, buffer: Buffer): Promise<void> {
    const path = this.pathOf(publicId, resourceType, format)
    await fs.mkdir(resolve(path, '..'), { recursive: true })
    await fs.writeFile(path, buffer, { flag: 'wx', mode: 0o600 })
  }

  async exists(publicId: string, resourceType: string, format: string): Promise<boolean> {
    try {
      await fs.access(this.pathOf(publicId, resourceType, format))
      return true
    } catch {
      return false
    }
  }

  protected async remove(publicId: string, resourceType: string): Promise<void> {
    // Solo compensación de una subida fallida (ver FileStorageService). `store` usa formato derivado del nombre.
    for (const entry of await fs.readdir(resolve(this.pathOf(publicId, resourceType, 'x'), '..')).catch(() => [] as string[])) {
      const base = publicId.split('/').pop()
      if (entry.startsWith(`${base}.`)) await fs.rm(join(resolve(this.pathOf(publicId, resourceType, 'x'), '..'), entry), { force: true })
    }
  }

  private pathOf(publicId: string, resourceType: string, format: string): string {
    const root = resolve(this.root)
    const ext = /^[A-Za-z0-9]+$/.test(format ?? '') ? `.${format}` : ''
    const path = resolve(root, resourceType || 'raw', `${publicId}${ext}`)
    if (!path.startsWith(root + sep)) throw new Error('Invalid public id')
    return path
  }
}
