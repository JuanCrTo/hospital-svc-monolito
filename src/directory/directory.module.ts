import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Membership } from 'src/iam/model/membership.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { Specialty } from './model/specialty.entity'
import { ProviderProfile } from './model/provider-profile.entity'
import { SpecialtyService } from './services/specialty.service'
import { ProviderDirectoryService } from './services/provider-directory.service'
import { ProviderAvailabilityService } from './services/provider-availability.service'
import { SpecialtyController } from './controllers/specialty.controller'
import { ProviderProfileController } from './controllers/provider-profile.controller'
import { DirectoryPortalController } from './controllers/directory-portal.controller'

/** Especialidades, perfiles profesionales y disponibilidad (directorio médico). */
@Module({
  imports: [TypeOrmModule.forFeature([Specialty, ProviderProfile, Membership]), LoggerModule, PortalCoreModule],
  controllers: [SpecialtyController, ProviderProfileController, DirectoryPortalController],
  providers: [SpecialtyService, ProviderDirectoryService, ProviderAvailabilityService],
  exports: [SpecialtyService, ProviderDirectoryService, ProviderAvailabilityService]
})
export class DirectoryModule {}
