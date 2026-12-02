import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Specialty } from 'src/directory/model/specialty.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { Referral } from './model/referral.entity'
import { ReferralCounterReference } from './model/referral-counter-reference.entity'
import { ReferralService } from './services/referral.service'
import { ReferralController } from './controllers/referral.controller'
import { ReferralPortalController } from './controllers/referral-portal.controller'

/** Remisiones: referencia y contrarreferencia (parte asistencial). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Referral, ReferralCounterReference, Encounter, Specialty, Facility]),
    LoggerModule,
    NotificationModule,
    PortalCoreModule
  ],
  controllers: [ReferralController, ReferralPortalController],
  providers: [ReferralService],
  exports: [ReferralService]
})
export class ReferralModule {}
