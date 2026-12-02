import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { HospitalParametersModule } from 'src/hospital-parameters/hospital-parameters.module'
import { LoggerModule } from 'src/common/logging/logger.module'
import { NotificationModule } from 'src/notification/notification.module'
import { Prescription } from 'src/pharmacy/model/prescription.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { MedicationRequestController } from './controllers/medication-request.controller'
import { MedicationRequestPortalController } from './controllers/medication-request-portal.controller'
import { PatientMedicationRequest } from './model/patient-medication-request.entity'
import { MedicationRequestService } from './services/medication-request.service'

/** Solicitudes de medicamentos del paciente (renovación / entrega) desde el portal y su bandeja en farmacia. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PatientMedicationRequest, Prescription]),
    LoggerModule,
    NotificationModule,
    PortalCoreModule,
    HospitalParametersModule
  ],
  controllers: [MedicationRequestPortalController, MedicationRequestController],
  providers: [MedicationRequestService]
})
export class MedicationRequestModule {}
