import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PatientBackground } from './model/patient-background.entity'
import { PatientBackgroundVersion } from './model/patient-background-version.entity'
import { ClinicalBackgroundService } from './services/clinical-background.service'
import { ClinicalBackgroundController } from './controllers/clinical-background.controller'
import { ClinicalBackgroundPortalController } from './controllers/clinical-background-portal.controller'

/** Antecedentes clínicos del paciente (Res. 1995 de 1999). */
@Module({
  imports: [TypeOrmModule.forFeature([PatientBackground, PatientBackgroundVersion, Encounter]), LoggerModule, PortalCoreModule],
  controllers: [ClinicalBackgroundController, ClinicalBackgroundPortalController],
  providers: [ClinicalBackgroundService],
  exports: [ClinicalBackgroundService]
})
export class ClinicalBackgroundModule {}
