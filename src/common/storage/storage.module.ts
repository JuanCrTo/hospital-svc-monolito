import { Module } from '@nestjs/common'
import { FileStorageService } from './file-storage.service'
import { CloudinaryFileStorageService } from './cloudinary-file-storage.service'
import { MemoryFileStorageService } from './memory-file-storage.service'
import { LoggerModule } from '../logging/logger.module'
import { SecurityEventService } from '../logging/security/security-event.service'
import { malwareScanConfigFromEnv } from './scanning/malware-scanner.factory'
import { MalwareEventThrottle, malwareEventThrottleConfigFromEnv } from './scanning/malware-event-throttle'

/** Cloudinary por defecto; `FILE_STORAGE_DRIVER=memory` (solo pruebas) usa memoria y se rechaza en producción.
 * Antimalware: MALWARE_SCAN_DRIVER=clamav|none (ver scanning/malware-scanner.factory.ts); lo detectado va a security_events, con
 * límite por actor/IP (MALWARE_EVENT_MAX_PER_WINDOW, MALWARE_EVENT_WINDOW_SECONDS; bloqueo opcional MALWARE_UPLOAD_BLOCK_*). */
@Module({
  imports: [LoggerModule],
  providers: [
    CloudinaryFileStorageService,
    MemoryFileStorageService,
    {
      provide: FileStorageService,
      inject: [CloudinaryFileStorageService, MemoryFileStorageService, SecurityEventService],
      useFactory: (
        cloudinary: CloudinaryFileStorageService,
        memory: MemoryFileStorageService,
        securityEvents: SecurityEventService
      ): FileStorageService => {
        const { scanner, failOpen } = malwareScanConfigFromEnv()
        const throttle = new MalwareEventThrottle(malwareEventThrottleConfigFromEnv())
        if (process.env.FILE_STORAGE_DRIVER !== 'memory') return cloudinary.useMalwareScanner(scanner, failOpen, securityEvents, throttle)
        if (process.env.NODE_ENV === 'production') throw new Error('FILE_STORAGE_DRIVER=memory is not allowed in production')
        return memory.useMalwareScanner(scanner, failOpen, securityEvents, throttle)
      }
    }
  ],
  exports: [FileStorageService]
})
export class StorageModule {}
