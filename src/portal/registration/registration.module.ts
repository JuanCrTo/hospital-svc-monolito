import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { EmailModule } from 'src/email/email.module'
import { PatientModule } from 'src/patient/patient.module'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PortalCoreModule } from '../core/portal-core.module'
import { RegistrationController } from './registration.controller'
import { RegistrationService } from './registration.service'

@Module({
  imports: [TypeOrmModule.forFeature([PatientEntity]), PatientModule, EmailModule, LoggerModule, PortalCoreModule],
  controllers: [RegistrationController],
  providers: [RegistrationService]
})
export class RegistrationModule {}
