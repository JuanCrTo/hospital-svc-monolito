import { Readable } from 'stream'

export interface UploadedFileLike {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

export interface StoreFileInput {
  buffer: Buffer
  originalName: string
  /** Carpeta lógica dentro del proveedor, p. ej. `hospital/{tenantId}/patients/{patientId}` */
  folder: string
  tags?: string[]
}

export interface StoredFile {
  publicId: string
  resourceType: string
  format: string
  sizeBytes: number
  checksumSha256: string
}

export interface FileDownload {
  stream: Readable
  fileName: string
  mimeType: string
}
