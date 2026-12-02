import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PlatformAdminGuard } from 'src/iam/platform-admin.guard'
import { createStorageUsageClient } from './storage-usage.client'
import { StorageMonitorController } from './storage-monitor.controller'
import { STORAGE_USAGE_CLIENT, StorageMonitorService } from './storage-monitor.service'

/** Monitoreo de almacenamiento (cuota/costo y huérfanos). La programación usa el ScheduleModule ya registrado. */
@Module({
  controllers: [StorageMonitorController],
  providers: [
    StorageMonitorService,
    PlatformAdminGuard,
    {
      provide: STORAGE_USAGE_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => createStorageUsageClient(key => config.get<string>(key))
    }
  ]
})
export class StorageMonitorModule {}
