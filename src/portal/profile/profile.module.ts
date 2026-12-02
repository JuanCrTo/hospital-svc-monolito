import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { RefreshToken } from 'src/iam/model/refresh-token.entity'
import { PatientContact } from 'src/patient/model/patient-contact.entity'
import { PatientModule } from 'src/patient/patient.module'
import { UserEntity } from 'src/user/model/user.entity'
import { PortalCoreModule } from '../core/portal-core.module'
import { ProfileController } from './profile.controller'
import { ProfileService } from './profile.service'

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, PatientContact, RefreshToken]), PatientModule, LoggerModule, PortalCoreModule],
  controllers: [ProfileController],
  providers: [ProfileService]
})
export class ProfileModule {}
