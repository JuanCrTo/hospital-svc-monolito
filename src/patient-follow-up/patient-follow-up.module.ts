import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { FollowUpPlan } from './model/follow-up-plan.entity'
import { FollowUpTask } from './model/follow-up-task.entity'
import { FollowUpPlanService } from './services/follow-up-plan.service'
import { FollowUpTaskService } from './services/follow-up-task.service'
import { PatientTimelineService } from './services/patient-timeline.service'
import { FollowUpController } from './controllers/follow-up.controller'
import { PatientTimelineController } from './controllers/patient-timeline.controller'
import { FollowUpPortalController } from './controllers/follow-up-portal.controller'

/** Seguimiento del paciente: planes de cuidado, tareas y línea de tiempo clínica. */
@Module({
  imports: [TypeOrmModule.forFeature([FollowUpPlan, FollowUpTask, Encounter, Membership]), LoggerModule, NotificationModule, PortalCoreModule],
  controllers: [FollowUpController, PatientTimelineController, FollowUpPortalController],
  providers: [FollowUpPlanService, FollowUpTaskService, PatientTimelineService],
  exports: [FollowUpPlanService, FollowUpTaskService, PatientTimelineService]
})
export class PatientFollowUpModule {}
