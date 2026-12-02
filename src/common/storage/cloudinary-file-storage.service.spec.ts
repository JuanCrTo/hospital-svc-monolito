import { BadRequestException, InternalServerErrorException } from '@nestjs/common'
import { storageUploadError } from './cloudinary-file-storage.service'

describe('storageUploadError', () => {
  it('un PDF que Cloudinary no puede leer es un 400 (culpa del archivo)', () => {
    const e = storageUploadError({ http_code: 400, message: 'Invalid PDF file' })
    expect(e).toBeInstanceOf(BadRequestException)
    expect(e.message).toBe('File is damaged or cannot be read')
  })
  it('credenciales, cuota o red siguen siendo 500', () => {
    expect(storageUploadError({ http_code: 401, message: 'Invalid api_key' })).toBeInstanceOf(InternalServerErrorException)
    expect(storageUploadError({ http_code: 420, message: 'Rate limit' })).toBeInstanceOf(InternalServerErrorException)
    expect(storageUploadError(undefined)).toBeInstanceOf(InternalServerErrorException)
  })
  it('el mensaje al cliente no expone el detalle del proveedor', () => {
    expect(storageUploadError({ http_code: 401, message: 'Invalid api_key 1234' }).message).not.toContain('1234')
  })
})
