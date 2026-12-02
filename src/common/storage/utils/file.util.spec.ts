import { BadRequestException } from '@nestjs/common'
import { assertAllowedFile, detectFileType } from './file.util'

const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)])
const tiffLe = Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.alloc(16)])
const tiffBe = Buffer.concat([Buffer.from([0x4d, 0x4d, 0x00, 0x2a]), Buffer.alloc(16)])
const dicom = Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), Buffer.alloc(16)])
const dicomJson = Buffer.from('{"00100010":{"vr":"PN"}}')
const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(32)])
const html = Buffer.from('<html><script>alert(1)</script></html>')

const file = (buffer: Buffer, mimetype: string) => ({ buffer, mimetype, size: buffer.length, originalname: 'a' }) as never

describe('detectFileType', () => {
  it.each([
    ['pdf', pdf, 'application/pdf'],
    ['png', png, 'image/png'],
    ['jpeg', jpeg, 'image/jpeg'],
    ['tiff little-endian', tiffLe, 'image/tiff'],
    ['tiff big-endian', tiffBe, 'image/tiff'],
    ['dicom', dicom, 'application/dicom'],
    ['dicom+json', dicomJson, 'application/dicom+json']
  ])('reconoce %s', (_n, buf, type) => expect(detectFileType(buf)).toBe(type))

  it.each([
    ['ejecutable', exe],
    ['html', html],
    ['vacío de firma', Buffer.alloc(40)],
    ['JSON roto', Buffer.from('{"a":')]
  ])('rechaza %s', (_n, buf) => expect(detectFileType(buf)).toBeNull())
})

describe('assertAllowedFile', () => {
  it('acepta un PDF real declarado como PDF', () => expect(() => assertAllowedFile(file(pdf, 'application/pdf'))).not.toThrow())
  it('rechaza un ejecutable declarado como PDF', () => expect(() => assertAllowedFile(file(exe, 'application/pdf'))).toThrow(BadRequestException))
  it('rechaza un HTML declarado como imagen', () => expect(() => assertAllowedFile(file(html, 'image/png'))).toThrow(BadRequestException))
  it('rechaza un PNG declarado como PDF', () => expect(() => assertAllowedFile(file(png, 'application/pdf'))).toThrow(BadRequestException))
  it('rechaza un tipo no permitido aunque el contenido sea válido', () =>
    expect(() => assertAllowedFile(file(pdf, 'text/html'))).toThrow('Unsupported file type'))
  it('rechaza archivos más grandes que el límite', () => expect(() => assertAllowedFile(file(pdf, 'application/pdf'), 4)).toThrow(/maximum size/))
  it('rechaza un archivo vacío', () => expect(() => assertAllowedFile(file(Buffer.alloc(0), 'application/pdf'))).toThrow('file is required'))
})
