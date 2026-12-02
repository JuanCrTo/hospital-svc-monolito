import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { Notification } from './model/notification.entity'
import { NotificationService } from './notification.service'
import { NotificationController } from './notification.controller'
import { NotificationPortalController } from './notification-portal.controller'

@Module({
  imports: [TypeOrmModule.forFeature([Notification]), PortalCoreModule],
  controllers: [NotificationController, NotificationPortalController],
  providers: [NotificationService],
  exports: [NotificationService]
})
export class NotificationModule {}
