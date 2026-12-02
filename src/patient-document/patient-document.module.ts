import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { StorageModule } from 'src/common/storage/storage.module'
import { Attachment } from 'src/order/model/attachment.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PatientDocument } from './model/patient-document.entity'
import { PatientDocumentService } from './patient-document.service'
import { PatientDocumentController } from './controllers/patient-document.controller'
import { PatientDocumentPortalController } from './controllers/patient-document-portal.controller'
import { PatientDocumentPortalEncountersController } from './controllers/patient-document-portal-encounters.controller'
import { PatientDocumentEncounterService } from './services/patient-document-encounter.service'
import { PatientDocumentNotifierService } from './services/patient-document-notifier.service'
import { NotificationModule } from 'src/notification/notification.module'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { Facility } from 'src/facility/model/facility.entity'

/** Repositorio documental del paciente + acceso a soportes clínicos desde el portal. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PatientDocument, Attachment, Encounter, ProviderProfile, Facility]),
    LoggerModule,
    StorageModule,
    PortalCoreModule,
    NotificationModule
  ],
  controllers: [PatientDocumentController, PatientDocumentPortalController, PatientDocumentPortalEncountersController],
  providers: [PatientDocumentService, PatientDocumentEncounterService, PatientDocumentNotifierService],
  exports: [PatientDocumentService]
})
export class PatientDocumentModule {}
