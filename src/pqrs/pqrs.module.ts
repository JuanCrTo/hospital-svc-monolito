import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { SequenceModule } from 'src/common/sequence/sequence.module'
import { Facility } from 'src/facility/model/facility.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PqrsRequest } from './model/pqrs-request.entity'
import { PqrsMessage } from './model/pqrs-message.entity'
import { PqrsService } from './pqrs.service'
import { PqrsController } from './controllers/pqrs.controller'
import { PqrsPortalController } from './controllers/pqrs-portal.controller'

/** Peticiones, quejas, reclamos, sugerencias y felicitaciones. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PqrsRequest, PqrsMessage, Facility, Membership]),
    LoggerModule,
    SequenceModule,
    NotificationModule,
    PortalCoreModule
  ],
  controllers: [PqrsController, PqrsPortalController],
  providers: [PqrsService],
  exports: [PqrsService]
})
export class PqrsModule {}
