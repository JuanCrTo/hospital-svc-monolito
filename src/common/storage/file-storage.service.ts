import { BadRequestException, HttpException, HttpStatus, Logger, ServiceUnavailableException } from '@nestjs/common'
import { Readable } from 'stream'
import { getLogContext } from '../logging/log-context.storage'
import { MALWARE_DETECTED_EVENT } from '../logging/security/security-event.constants'
import type { SecurityEventRecord } from '../logging/security/security-event.service'
import { StoredFile, StoreFileInput } from './interfaces/file-storage.interface'
import { MalwareScanner, NoopMalwareScanner } from './scanning/malware-scanner'
import { MalwareEventIdentity, MalwareEventThrottle, SuppressedSummary } from './scanning/malware-event-throttle'

const logger = new Logger('FileStorage')

/** Lo mínimo de SecurityEventService que se usa aquí (evita acoplar el almacenamiento al módulo de logging). */
export interface MalwareSecurityEventRecorder {
  record(entry: SecurityEventRecord): Promise<void>
}

/**
 * Puerto de almacenamiento de archivos. La implementación concreta se inyecta en StorageModule.
 *
 * Política de retención: los archivos clínicos NUNCA se borran desde la aplicación (anular es lógico). `remove` existe
 * solo para deshacer una subida cuyo registro no llegó a guardarse (archivo huérfano), vía `storeAndPersist`.
 */
export abstract class FileStorageService {
  abstract store(input: StoreFileInput): Promise<StoredFile>
  abstract openDownload(publicId: string, format: string, resourceType: string): Promise<Readable>
  /** Solo para compensar una subida fallida. No usar para "borrar" documentos: eso es un borrado lógico. */
  protected abstract remove(publicId: string, resourceType: string): Promise<void>

  /** Lo asigna StorageModule (setter: las subclases conservan su constructor). Sin asignar, no se analiza. */
  private malwareScanner: MalwareScanner = new NoopMalwareScanner()
  private malwareScanFailOpen = false
  private securityEvents: MalwareSecurityEventRecorder | null = null
  /** Sin asignar: un evento por detección (comportamiento previo). */
  private malwareEventThrottle: MalwareEventThrottle | null = null

  useMalwareScanner(
    scanner: MalwareScanner,
    failOpen = false,
    securityEvents: MalwareSecurityEventRecorder | null = null,
    throttle: MalwareEventThrottle | null = null
  ): this {
    this.malwareScanner = scanner
    this.malwareScanFailOpen = failOpen
    this.securityEvents = securityEvents
    this.malwareEventThrottle = throttle
    if (throttle) throttle.onSummary = summary => this.recordSuppressedSummary(summary)
    return this
  }

  private currentIdentity(): MalwareEventIdentity {
    const context = getLogContext()
    return { userId: context?.actorUserId ?? null, tenantId: context?.tenantId ?? null, ip: context?.ip ?? null }
  }

  /**
   * Analiza el contenido antes de subirlo. Infectado → 400 genérico (la firma solo va al log).
   * Escáner caído → 503 (fail-closed), salvo MALWARE_SCAN_FAIL_OPEN=true, que lo acepta y lo deja en el log.
   */
  private async assertNoMalware(input: StoreFileInput): Promise<void> {
    // Bloqueo temporal tras muchas detecciones (solo con MALWARE_UPLOAD_BLOCK_THRESHOLD > 0).
    if (this.malwareEventThrottle?.isBlocked(this.currentIdentity())) {
      throw new HttpException('Too many rejected uploads. Try again later.', HttpStatus.TOO_MANY_REQUESTS)
    }
    let result
    try {
      result = await this.malwareScanner.scan(input.buffer)
    } catch (error) {
      const reason = (error as Error)?.message ?? String(error)
      if (this.malwareScanFailOpen) {
        logger.error(`Malware scan unavailable, file accepted WITHOUT scan (fail-open) folder=${input.folder}: ${reason}`)
        return
      }
      logger.error(`Malware scan unavailable, upload rejected (fail-closed) folder=${input.folder}: ${reason}`)
      throw new ServiceUnavailableException('Malware scan unavailable. Try again later.')
    }
    if (!result.clean) {
      logger.warn(
        `SECURITY malware_detected scanner=${this.malwareScanner.name} signature="${result.signature}" folder=${input.folder} name="${input.originalName}"`
      )
      await this.recordMalwareDetected(result.signature, input)
      throw new BadRequestException('File rejected by malware scan')
    }
  }

  /**
   * Evento de seguridad `malware_detected` (cadena "security", vía SecurityEventService). Datos: hospital, actor e IP del
   * contexto de la petición, escáner, firma y tamaño. La firma (p. ej. "Eicar-Signature") describe al archivo, no al paciente.
   * NO van el contenido, el nombre del archivo ni la carpeta (pueden contener nombres o el id del paciente).
   * Si el registro falla, solo queda en el log: la subida se rechaza igual con 400.
   * Con límite (MalwareEventThrottle) las repeticiones del mismo actor/IP se suprimen y se resumen al cerrar la ventana.
   */
  private async recordMalwareDetected(signature: string | undefined, input: StoreFileInput): Promise<void> {
    if (!this.securityEvents) return
    const identity = this.currentIdentity()
    if (this.malwareEventThrottle) {
      const { decision, summaries } = this.malwareEventThrottle.register(identity)
      for (const summary of summaries) await this.recordSuppressedSummary(summary)
      if (decision.record === false) {
        logger.warn(
          `SECURITY malware_detected event suppressed (throttle) key=${MalwareEventThrottle.keyOf(identity)} suppressed=${decision.suppressedSoFar}`
        )
        return
      }
    }
    await this.safeRecord({
      ...identity,
      details: { scanner: this.malwareScanner.name, signature: signature ?? null, sizeBytes: input.buffer.length }
    })
  }

  /** Resumen de una ventana con eventos suprimidos: mismo tipo de evento, `details.suppressedCount` > 0. */
  private async recordSuppressedSummary(summary: SuppressedSummary): Promise<void> {
    if (!this.securityEvents) return
    const { suppressedCount, windowStart, windowEnd, ...identity } = summary
    await this.safeRecord({ ...identity, details: { scanner: this.malwareScanner.name, summary: true, suppressedCount, windowStart, windowEnd } })
  }

  private async safeRecord(entry: MalwareEventIdentity & { details: Record<string, unknown> }): Promise<void> {
    try {
      await this.securityEvents?.record({
        eventType: MALWARE_DETECTED_EVENT,
        outcome: 'blocked',
        userId: entry.userId,
        tenantId: entry.tenantId,
        ip: entry.ip,
        details: entry.details
      })
    } catch (error) {
      logger.error(`SECURITY EVENT NOT RECORDED (malware_detected): ${(error as Error)?.message ?? error}`)
    }
  }

  /**
   * Analiza el archivo (antimalware), lo sube y guarda su registro. Si el registro falla (validación, base caída, bitácora), borra el archivo recién
   * subido para no dejar huérfanos sin dueño ni trazabilidad, y relanza el error original.
   */
  async storeAndPersist<T>(input: StoreFileInput, persist: (stored: StoredFile) => Promise<T>): Promise<T> {
    await this.assertNoMalware(input)
    const stored = await this.store(input)
    try {
      return await persist(stored)
    } catch (error) {
      try {
        await this.remove(stored.publicId, stored.resourceType)
      } catch (cleanup) {
        // Queda en el log para limpiarlo a mano (informe de retención: archivos sin registro).
        logger.error(`Archivo huérfano sin poder borrar (${stored.publicId}): ${(cleanup as Error)?.message ?? cleanup}`)
      }
      throw error
    }
  }
}
