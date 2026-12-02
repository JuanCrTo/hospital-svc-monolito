import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { SequenceModule } from 'src/common/sequence/sequence.module'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { ServiceAuthorization } from './model/service-authorization.entity'
import { ServiceAuthorizationService } from './service-authorization.service'
import { ServiceAuthorizationController } from './controllers/service-authorization.controller'
import { ServiceAuthorizationPortalController } from './controllers/service-authorization-portal.controller'

/** Autorizaciones de servicios ante EPS/aseguradoras. */
@Module({
  imports: [
    TypeOrmModule.forFeature([ServiceAuthorization, InsuranceCoverage, ClinicalOrder]),
    LoggerModule,
    SequenceModule,
    NotificationModule,
    PortalCoreModule
  ],
  controllers: [ServiceAuthorizationController, ServiceAuthorizationPortalController],
  providers: [ServiceAuthorizationService],
  exports: [ServiceAuthorizationService]
})
export class ServiceAuthorizationModule {}
