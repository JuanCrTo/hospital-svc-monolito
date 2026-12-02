import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createHash } from 'crypto'
import { extname } from 'path'
import { Readable } from 'stream'
import axios from 'axios'
import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from 'cloudinary'
import { v4 as uuidv4 } from 'uuid'
import { FileStorageService } from './file-storage.service'
import { StoredFile, StoreFileInput } from './interfaces/file-storage.interface'
import { setDownloadLength } from './utils/file.util'

const logger = new Logger('CloudinaryFileStorage')

/**
 * Traduce el error del proveedor: si Cloudinary rechaza el CONTENIDO (400, p. ej. «Invalid PDF file»), es culpa del
 * archivo y se responde 400 para que la pantalla lo explique; cualquier otra falla (red, credenciales, cuota) es 500.
 */
export function storageUploadError(error: { http_code?: number; message?: string } | undefined | null): Error {
  if (error?.http_code === 400) {
    logger.warn(`Cloudinary rechazó el archivo: ${String(error.message ?? '').slice(0, 200)}`)
    return new BadRequestException('File is damaged or cannot be read')
  }
  logger.error(`No se pudo guardar en Cloudinary (${error?.http_code ?? 'sin código'}): ${String(error?.message ?? '').slice(0, 200)}`)
  return new InternalServerErrorException('File could not be stored')
}

/** Espera máxima por las cabeceras de Cloudinary y por cada tramo de silencio durante la descarga. */
const DOWNLOAD_RESPONSE_TIMEOUT_MS = 20_000
const DOWNLOAD_IDLE_TIMEOUT_MS = 30_000

const REQUIRED_KEYS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']

@Injectable()
export class CloudinaryFileStorageService extends FileStorageService {
  constructor(private readonly configService: ConfigService) {
    super()
    cloudinary.config({
      cloud_name: this.configService.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.configService.get<string>('CLOUDINARY_API_KEY'),
      api_secret: this.configService.get<string>('CLOUDINARY_API_SECRET'),
      secure: true
    })
  }

  async store(input: StoreFileInput): Promise<StoredFile> {
    this.assertConfigured()
    const checksumSha256 = createHash('sha256').update(input.buffer).digest('hex')

    const options: UploadApiOptions = {
      resource_type: 'auto',
      type: 'private',
      public_id: `${input.folder}/${uuidv4()}`,
      filename_override: input.originalName,
      use_filename: false,
      unique_filename: false,
      overwrite: false,
      tags: ['his', ...(input.tags ?? [])]
    }

    const result = await this.uploadBuffer(input.buffer, options)
    return {
      publicId: result.public_id,
      resourceType: result.resource_type,
      format: result.format || this.extensionOf(input.originalName),
      sizeBytes: result.bytes ?? input.buffer.length,
      checksumSha256
    }
  }

  async openDownload(publicId: string, format: string, resourceType: string): Promise<Readable> {
    this.assertConfigured()
    const url = cloudinary.utils.private_download_url(publicId, format, {
      resource_type: resourceType as 'image' | 'video' | 'raw',
      type: 'private',
      attachment: false
    })

    try {
      const response = await axios.get<Readable>(url, {
        responseType: 'stream',
        // Tiempo máximo hasta recibir las cabeceras; después el cuerpo fluye sin límite total (archivos grandes).
        timeout: DOWNLOAD_RESPONSE_TIMEOUT_MS,
        maxRedirects: 3,
        // Sin compresión: los PDF/imágenes ya vienen comprimidos y así Content-Length es el tamaño real del archivo.
        headers: { 'Accept-Encoding': 'identity' }
      })
      const stream = response.data
      // Si Cloudinary se queda callado a mitad del cuerpo, se corta: `pipeDownload` lo registra y cierra la respuesta.
      const socket = (stream as Readable & { socket?: { setTimeout(ms: number, cb: () => void): void } }).socket
      socket?.setTimeout(DOWNLOAD_IDLE_TIMEOUT_MS, () => stream.destroy(new Error('Storage download stalled')))
      const encoded = Boolean(response.headers['content-encoding']) && response.headers['content-encoding'] !== 'identity'
      return encoded ? stream : setDownloadLength(stream, response.headers['content-length'] as string | undefined)
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status
      logger.error(`No se pudo leer de Cloudinary (${status ?? (error as { code?: string })?.code ?? 'sin código'}): ${publicId}`)
      throw new InternalServerErrorException('File could not be retrieved from storage')
    }
  }

  protected async remove(publicId: string, resourceType: string): Promise<void> {
    this.assertConfigured()
    await cloudinary.api.delete_resources([publicId], { type: 'private', resource_type: resourceType as 'image' | 'video' | 'raw' })
  }

  private uploadBuffer(buffer: Buffer, options: UploadApiOptions): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
        if (error || !result) {
          reject(storageUploadError(error))
          return
        }
        resolve(result)
      })
      stream.end(buffer)
    })
  }

  private assertConfigured(): void {
    const configured = REQUIRED_KEYS.every(key => Boolean(this.configService.get<string>(key)))
    if (!configured) throw new InternalServerErrorException('File storage is not configured')
  }

  private extensionOf(originalName: string): string {
    return extname(originalName).replace('.', '').toLowerCase() || 'bin'
  }
}
