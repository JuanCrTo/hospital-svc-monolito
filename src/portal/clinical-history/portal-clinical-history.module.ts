import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { PatientAllergy } from 'src/allergy/model/patient-allergy.entity'
import { ClinicalNote } from 'src/clinical/model/clinical-note.entity'
import { Diagnosis } from 'src/clinical/model/diagnosis.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { LoggerModule } from 'src/common/logging/logger.module'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { PatientDocument } from 'src/patient-document/model/patient-document.entity'
import { PortalCoreModule } from '../core/portal-core.module'
import { PortalClinicalHistoryController } from './controllers/portal-clinical-history.controller'
import { PortalClinicalHistoryService } from './services/portal-clinical-history.service'

/** Portal del paciente: «Mi historia clínica» (solo lectura). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Encounter, Diagnosis, ClinicalNote, PatientAllergy, PatientDocument, ProviderProfile, Facility]),
    LoggerModule,
    PortalCoreModule
  ],
  controllers: [PortalClinicalHistoryController],
  providers: [PortalClinicalHistoryService]
})
export class PortalClinicalHistoryModule {}
