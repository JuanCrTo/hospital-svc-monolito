import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { BillingModule } from 'src/billing/billing.module'
import { NotificationModule } from 'src/notification/notification.module'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PqrsRequest } from 'src/pqrs/model/pqrs-request.entity'
import { ServiceAuthorization } from 'src/service-authorization/model/service-authorization.entity'
import { PortalCoreModule } from '../core/portal-core.module'
import { CareModule } from '../care/care.module'
import { OverviewController } from './overview.controller'
import { OverviewService } from './overview.service'

@Module({
  imports: [
    TypeOrmModule.forFeature([PatientEntity, PqrsRequest, ServiceAuthorization]),
    CareModule,
    BillingModule,
    NotificationModule,
    PortalCoreModule
  ],
  controllers: [OverviewController],
  providers: [OverviewService]
})
export class OverviewModule {}
