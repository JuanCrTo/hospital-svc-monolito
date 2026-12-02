import { Injectable } from '@nestjs/common'
import { createHash } from 'crypto'
import { extname } from 'path'
import { Readable } from 'stream'
import { v4 as uuidv4 } from 'uuid'
import { FileStorageService } from './file-storage.service'
import { StoredFile, StoreFileInput } from './interfaces/file-storage.interface'
import { setDownloadLength } from './utils/file.util'

const MEMORY_DOWNLOAD_CHUNK_BYTES = 64 * 1024

/**
 * Almacenamiento en memoria SOLO para pruebas de integración (`FILE_STORAGE_DRIVER=memory`): permite probar los flujos
 * de archivos sin credenciales de Cloudinary. Se pierde al reiniciar y `StorageModule` lo rechaza en producción.
 */
@Injectable()
export class MemoryFileStorageService extends FileStorageService {
  private readonly files = new Map<string, Buffer>()

  async store(input: StoreFileInput): Promise<StoredFile> {
    const publicId = `${input.folder}/${uuidv4()}`
    const format = extname(input.originalName).replace('.', '').toLowerCase() || 'bin'
    this.files.set(publicId, Buffer.from(input.buffer))
    return {
      publicId,
      resourceType: 'raw',
      format,
      sizeBytes: input.buffer.length,
      checksumSha256: createHash('sha256').update(input.buffer).digest('hex')
    }
  }

  protected async remove(publicId: string): Promise<void> {
    this.files.delete(publicId)
  }

  /** Solo pruebas: cuántos archivos hay guardados. */
  count(): number {
    return this.files.size
  }

  async openDownload(publicId: string): Promise<Readable> {
    const buffer = this.files.get(publicId)
    if (!buffer) throw new Error('File not found in memory storage')
    // Trozos de 64 KB (como llegaría de la red) para que la contrapresión y los cortes se comporten como en producción.
    const chunks = function* () {
      for (let i = 0; i < buffer.length; i += MEMORY_DOWNLOAD_CHUNK_BYTES) yield buffer.subarray(i, i + MEMORY_DOWNLOAD_CHUNK_BYTES)
    }
    return setDownloadLength(Readable.from(chunks(), { objectMode: false }), buffer.length)
  }
}
