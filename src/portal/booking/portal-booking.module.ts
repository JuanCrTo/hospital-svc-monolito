import { Module } from '@nestjs/common'
import { AppointmentModule } from 'src/appointment/appointment.module'
import { LoggerModule } from 'src/common/logging/logger.module'
import { DirectoryModule } from 'src/directory/directory.module'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from '../core/portal-core.module'
import { CareModule } from '../care/care.module'
import { PortalBookingController } from './portal-booking.controller'
import { PortalBookingService } from './portal-booking.service'

/** Autoagendamiento de citas del portal con la disponibilidad real del profesional. */
@Module({
  imports: [AppointmentModule, DirectoryModule, NotificationModule, CareModule, LoggerModule, PortalCoreModule],
  controllers: [PortalBookingController],
  providers: [PortalBookingService]
})
export class PortalBookingModule {}
