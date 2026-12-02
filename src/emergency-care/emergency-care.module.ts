import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { LoggerModule } from 'src/common/logging/logger.module'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { EmergencyCareController } from './controllers/emergency-care.controller'
import { EmergencyTriage } from './model/emergency-triage.entity'
import { EmergencyVisit } from './model/emergency-visit.entity'
import { EmergencyCareService } from './services/emergency-care.service'

/** Urgencias: ingreso, triage (Res. 5596/2015), atención, disposición y tablero. */
@Module({
  imports: [TypeOrmModule.forFeature([EmergencyVisit, EmergencyTriage, Encounter]), LoggerModule, NotificationModule, PortalCoreModule],
  controllers: [EmergencyCareController],
  providers: [EmergencyCareService],
  exports: [EmergencyCareService]
})
export class EmergencyCareModule {}
