import { BadRequestException, ServiceUnavailableException } from '@nestjs/common'
import { MemoryFileStorageService } from './memory-file-storage.service'
import { MalwareScanner, MalwareScanUnavailableError, ScanResult } from './scanning/malware-scanner'

class FakeScanner extends MalwareScanner {
  readonly name = 'fake'
  constructor(private readonly outcome: ScanResult | Error) {
    super()
  }
  async scan(): Promise<ScanResult> {
    if (this.outcome instanceof Error) throw this.outcome
    return this.outcome
  }
}

const input = { buffer: Buffer.from('%PDF-1.4 x'), originalName: 'a.pdf', folder: 'hospital/t/p' }

describe('FileStorageService.storeAndPersist (archivos huérfanos)', () => {
  it('si el registro se guarda, el archivo queda', async () => {
    const storage = new MemoryFileStorageService()
    const id = await storage.storeAndPersist(input, async stored => stored.publicId)
    expect(storage.count()).toBe(1)
    expect(id).toMatch(/^hospital\/t\/p\//)
  })

  it('si el registro falla, borra el archivo recién subido y relanza el error original', async () => {
    const storage = new MemoryFileStorageService()
    await expect(
      storage.storeAndPersist(input, async () => {
        throw new Error('la base no respondió')
      })
    ).rejects.toThrow('la base no respondió')
    expect(storage.count()).toBe(0)
  })

  it('si tampoco se puede borrar, relanza el error ORIGINAL (no el de limpieza)', async () => {
    const storage = new MemoryFileStorageService()
    ;(storage as unknown as { remove: () => Promise<void> }).remove = async () => {
      throw new Error('proveedor caído')
    }
    await expect(
      storage.storeAndPersist(input, async () => {
        throw new Error('fallo de bitácora')
      })
    ).rejects.toThrow('fallo de bitácora')
  })
})

describe('FileStorageService.storeAndPersist (antimalware)', () => {
  it('infectado → 400 genérico, sin subir ni registrar', async () => {
    const storage = new MemoryFileStorageService().useMalwareScanner(new FakeScanner({ clean: false, signature: 'Eicar' }))
    const persist = jest.fn()
    const error = (await storage.storeAndPersist(input, persist).catch((e: unknown) => e)) as BadRequestException
    expect(error).toBeInstanceOf(BadRequestException)
    expect(error.message).toBe('File rejected by malware scan')
    expect(storage.count()).toBe(0)
    expect(persist).not.toHaveBeenCalled()
  })

  it('escáner caído → 503 (fail-closed) sin subir', async () => {
    const storage = new MemoryFileStorageService().useMalwareScanner(new FakeScanner(new MalwareScanUnavailableError('down')))
    await expect(storage.storeAndPersist(input, async () => 1)).rejects.toBeInstanceOf(ServiceUnavailableException)
    expect(storage.count()).toBe(0)
  })

  it('escáner caído con fail-open → se acepta', async () => {
    const storage = new MemoryFileStorageService().useMalwareScanner(new FakeScanner(new MalwareScanUnavailableError('down')), true)
    await expect(storage.storeAndPersist(input, async () => 1)).resolves.toBe(1)
    expect(storage.count()).toBe(1)
  })

  it('limpio → se guarda', async () => {
    const storage = new MemoryFileStorageService().useMalwareScanner(new FakeScanner({ clean: true }))
    await expect(storage.storeAndPersist(input, async () => 1)).resolves.toBe(1)
  })
})
