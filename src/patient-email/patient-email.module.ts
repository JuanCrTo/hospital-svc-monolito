import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { EmailModule } from 'src/email/email.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PatientEmailDispatcherService } from './patient-email-dispatcher.service'
import { PatientEmailPreferenceController } from './patient-email-preference.controller'
import { PatientEmailPreferenceService } from './patient-email-preference.service'

/** Correos al paciente del portal: resultado nuevo, recordatorio y confirmación de cita, y su preferencia de no recibirlos. */
@Module({
  imports: [EmailModule, LoggerModule, PortalCoreModule],
  controllers: [PatientEmailPreferenceController],
  providers: [PatientEmailDispatcherService, PatientEmailPreferenceService]
})
export class PatientEmailModule {}
