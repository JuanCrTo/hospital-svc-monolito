import { BadRequestException, Logger } from '@nestjs/common'
import { Response } from 'express'
import { pipeline, Readable } from 'stream'
import { FileDownload, UploadedFileLike } from '../interfaces/file-storage.interface'

export const DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/tiff',
  'application/dicom',
  'application/dicom+json'
])

export const DEFAULT_MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

const startsWith = (buf: Buffer, bytes: number[], offset = 0): boolean =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b)

/**
 * Tipo real del archivo según su contenido (firma inicial), sin fiarse del tipo que declara el navegador.
 * Devuelve `null` si no corresponde a ningún tipo permitido.
 */
export function detectFileType(buffer: Buffer): string | null {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf' // %PDF-
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(buffer, [0x49, 0x49, 0x2a, 0x00]) || startsWith(buffer, [0x4d, 0x4d, 0x00, 0x2a])) return 'image/tiff'
  if (startsWith(buffer, [0x44, 0x49, 0x43, 0x4d], 128)) return 'application/dicom' // «DICM» tras 128 bytes de preámbulo
  const head = buffer.subarray(0, 64).toString('utf8').trimStart()
  if (head.startsWith('{') || head.startsWith('[')) {
    try {
      JSON.parse(buffer.toString('utf8'))
      return 'application/dicom+json'
    } catch {
      return null
    }
  }
  return null
}

/**
 * Valida el archivo recibido: tipo permitido, tamaño y que el CONTENIDO coincida con el tipo declarado
 * (un ejecutable o un HTML renombrado como PDF se rechaza).
 */
export function assertAllowedFile(file: UploadedFileLike, maxBytes = DEFAULT_MAX_DOCUMENT_BYTES, allowed = DOCUMENT_MIME_TYPES): void {
  if (!file?.buffer?.length) throw new BadRequestException('file is required')
  if (!allowed.has(file.mimetype)) throw new BadRequestException('Unsupported file type')
  if (file.size > maxBytes) throw new BadRequestException(`File exceeds the maximum size of ${maxBytes} bytes`)
  const real = detectFileType(file.buffer)
  if (real !== file.mimetype) throw new BadRequestException('File content does not match its declared type')
}

export function sanitizeFileName(name: string): string {
  return name.replace(/["\\\r\n]/g, '_')
}

const downloadLogger = new Logger('FileDownload')

/** Tamaño conocido de cada stream de descarga (lo anotan los almacenamientos para enviar Content-Length). */
const downloadLengths = new WeakMap<Readable, number>()

/** Anota el tamaño total del stream para que `pipeDownload` envíe Content-Length (el cliente detecta descargas cortadas). */
export function setDownloadLength<T extends Readable>(stream: T, bytes: number | string | undefined | null): T {
  const n = Number(bytes)
  if (Number.isSafeInteger(n) && n >= 0) downloadLengths.set(stream, n)
  return stream
}

export function getDownloadLength(stream: Readable): number | undefined {
  return downloadLengths.get(stream)
}

/**
 * Envía un archivo como stream privado autenticado, sin cargarlo en memoria (con contrapresión).
 * - Si el cliente corta la conexión, `pipeline` destruye el stream de origen (y con él el socket hacia el almacenamiento).
 * - Si el origen falla a mitad, se registra y se corta la respuesta (el cliente ve la descarga incompleta, no se queda
 *   esperando). Los fallos antes del primer byte ya los traduce `openDownload` (500).
 */
export function pipeDownload(res: Response, download: FileDownload): void {
  res.setHeader('Content-Type', download.mimeType)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFileName(download.fileName)}"`)
  res.setHeader('Cache-Control', 'private, no-store')
  const length = getDownloadLength(download.stream)
  if (length !== undefined) res.setHeader('Content-Length', String(length))
  let sent = 0
  pipeline(download.stream, res, error => {
    if (!error) return
    if ((error as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE') {
      downloadLogger.debug(`Descarga cancelada por el cliente tras ${sent} bytes`)
      return
    }
    // `pipeline` ya destruyó la respuesta: el cliente recibe la conexión cortada (descarga incompleta), no una espera eterna.
    downloadLogger.error(`Descarga interrumpida tras ${sent} bytes: ${error.message}`)
  })
  download.stream.on('data', (chunk: Buffer) => {
    sent += chunk.length
  })
}
