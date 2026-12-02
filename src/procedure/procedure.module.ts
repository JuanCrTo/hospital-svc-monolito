import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { FacilityAssignment } from 'src/iam/model/facility-assignment.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PatientDocument } from 'src/patient-document/model/patient-document.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { Procedure } from './model/procedure.entity'
import { ProcedureAddendum } from './model/procedure-addendum.entity'
import { ProcedureService } from './services/procedure.service'
import { ProcedureController } from './controllers/procedure.controller'
import { ProcedurePortalController } from './controllers/procedure-portal.controller'

/** Procedimientos clínicos: solicitud, programación, consentimiento, realización y adendas. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Procedure, ProcedureAddendum, Encounter, PatientDocument, Membership, FacilityAssignment]),
    LoggerModule,
    NotificationModule,
    PortalCoreModule
  ],
  controllers: [ProcedureController, ProcedurePortalController],
  providers: [ProcedureService],
  exports: [ProcedureService]
})
export class ProcedureModule {}
