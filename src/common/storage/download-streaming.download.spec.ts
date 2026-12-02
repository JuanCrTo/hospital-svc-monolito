import { InternalServerErrorException, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { v2 as cloudinary } from 'cloudinary'
import { Response } from 'express'
import * as http from 'http'
import { AddressInfo } from 'net'
import { Readable } from 'stream'
import { CloudinaryFileStorageService } from './cloudinary-file-storage.service'
import { MemoryFileStorageService } from './memory-file-storage.service'
import { getDownloadLength, pipeDownload, setDownloadLength } from './utils/file.util'

/** Servidor local que responde con `handler`; devuelve su URL base y cómo cerrarlo. */
async function serve(handler: http.RequestListener): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>(resolve => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}

/** Descarga y devuelve estado, cabeceras, bytes recibidos y si la conexión terminó con error. */
function fetchAll(url: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; bytes: number; error?: string }> {
  return new Promise(resolve => {
    http
      .get(url, res => {
        let bytes = 0
        res.on('data', (c: Buffer) => (bytes += c.length))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes }))
        res.on('error', e => resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, error: e.message }))
        res.on('aborted', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, error: 'aborted' }))
      })
      .on('error', e => resolve({ status: 0, headers: {}, bytes: 0, error: e.message }))
  })
}

const MB = 1024 * 1024
const waitFor = async (cond: () => boolean, ms = 2000): Promise<boolean> => {
  const end = Date.now() + ms
  while (!cond() && Date.now() < end) await new Promise(r => setTimeout(r, 10))
  return cond()
}

describe('pipeDownload (streaming de descargas)', () => {
  it('envía el archivo completo con Content-Length, nosniff y no-store', async () => {
    const memory = new MemoryFileStorageService()
    const stored = await memory.store({ buffer: Buffer.alloc(3 * MB, 7), originalName: 'grande.pdf', folder: 't' })
    const api = await serve(async (_req, res) => {
      const stream = await memory.openDownload(stored.publicId)
      pipeDownload(res as unknown as Response, { stream, fileName: 'gran"de.pdf', mimeType: 'application/pdf' })
    })
    try {
      const r = await fetchAll(api.url)
      expect(r.status).toBe(200)
      expect(r.bytes).toBe(3 * MB)
      expect(r.headers['content-length']).toBe(String(3 * MB))
      expect(r.headers['x-content-type-options']).toBe('nosniff')
      expect(r.headers['cache-control']).toBe('private, no-store')
      expect(r.headers['content-disposition']).toBe('attachment; filename="gran_de.pdf"')
      expect(r.error).toBeUndefined()
    } finally {
      await api.close()
    }
  })

  it('si el cliente corta la conexión, destruye el stream de origen', async () => {
    let source: Readable | undefined
    const api = await serve((_req, res) => {
      // Origen "infinito" y lento: solo termina si alguien lo destruye.
      source = new Readable({ read() {} })
      const timer = setInterval(() => source?.push(Buffer.alloc(64 * 1024)), 5)
      source.on('close', () => clearInterval(timer))
      pipeDownload(res as unknown as Response, { stream: source, fileName: 'x.pdf', mimeType: 'application/pdf' })
    })
    try {
      await new Promise<void>(resolve => {
        const req = http.get(api.url, res => {
          res.once('data', () => {
            req.destroy()
            resolve()
          })
        })
        req.on('error', () => undefined)
      })
      expect(await waitFor(() => source?.destroyed === true)).toBe(true)
    } finally {
      await api.close()
    }
  })

  it('si el origen falla a mitad, corta la respuesta (no queda colgada) y lo registra', async () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
    const api = await serve((_req, res) => {
      const source = new Readable({ read() {} })
      setDownloadLength(source, 2 * MB)
      source.push(Buffer.alloc(256 * 1024))
      setTimeout(() => source.destroy(new Error('socket hang up')), 20)
      pipeDownload(res as unknown as Response, { stream: source, fileName: 'x.pdf', mimeType: 'application/pdf' })
    })
    try {
      const r = await fetchAll(api.url)
      expect(r.error).toBeDefined()
      expect(r.bytes).toBeLessThan(2 * MB)
      expect(await waitFor(() => logged.mock.calls.some(c => /interrumpida/.test(String(c[0]))))).toBe(true)
    } finally {
      logged.mockRestore()
      await api.close()
    }
  })

  it('setDownloadLength ignora tamaños inválidos', () => {
    expect(getDownloadLength(setDownloadLength(Readable.from([]), 'abc'))).toBeUndefined()
    expect(getDownloadLength(setDownloadLength(Readable.from([]), '42'))).toBe(42)
  })
})

describe('CloudinaryFileStorageService.openDownload (contra un Cloudinary falso local)', () => {
  const config = { get: (k: string) => ({ CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' })[k] }
  let fake: { url: string; close: () => Promise<void> }
  let behaviour: (res: http.ServerResponse) => void

  beforeAll(async () => {
    fake = await serve((_req, res) => behaviour(res))
  })
  afterAll(() => fake.close())
  beforeEach(() => {
    jest.spyOn(cloudinary.utils, 'private_download_url').mockReturnValue(`${fake.url}/download`)
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => jest.restoreAllMocks())

  it('propaga Content-Length del proveedor y entrega el cuerpo en flujo', async () => {
    behaviour = res => {
      res.writeHead(200, { 'Content-Length': String(MB), 'Content-Type': 'application/pdf' })
      res.end(Buffer.alloc(MB, 1))
    }
    const service = new CloudinaryFileStorageService(config as unknown as ConfigService)
    const stream = await service.openDownload('p', 'pdf', 'raw')
    expect(getDownloadLength(stream)).toBe(MB)
    let bytes = 0
    for await (const chunk of stream) bytes += (chunk as Buffer).length
    expect(bytes).toBe(MB)
  })

  it('un error del proveedor se traduce a 500 (y se registra)', async () => {
    behaviour = res => {
      res.writeHead(404)
      res.end()
    }
    const service = new CloudinaryFileStorageService(config as unknown as ConfigService)
    await expect(service.openDownload('p', 'pdf', 'raw')).rejects.toBeInstanceOf(InternalServerErrorException)
  })
})
