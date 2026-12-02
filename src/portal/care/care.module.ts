import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AppointmentModule } from 'src/appointment/appointment.module'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { LoggerModule } from 'src/common/logging/logger.module'
import { DirectoryModule } from 'src/directory/directory.module'
import { ProviderProfile } from 'src/directory/model/provider-profile.entity'
import { Facility } from 'src/facility/model/facility.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { Attachment } from 'src/order/model/attachment.entity'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { ImagingStudy } from 'src/order/model/imaging-study.entity'
import { LabResult } from 'src/order/model/lab-result.entity'
import { Prescription } from 'src/pharmacy/model/prescription.entity'
import { PortalCoreModule } from '../core/portal-core.module'
import { PortalAppointmentService } from './services/portal-appointment.service'
import { PortalHealthRecordService } from './services/portal-health-record.service'
import { PortalAppointmentController } from './controllers/portal-appointment.controller'
import { PortalHealthRecordController } from './controllers/portal-health-record.controller'

/** Autoservicio clínico del paciente: citas e historia (órdenes, resultados, imágenes, fórmulas). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Appointment, ProviderProfile, Facility, ClinicalOrder, LabResult, ImagingStudy, Attachment, Prescription]),
    AppointmentModule,
    DirectoryModule,
    NotificationModule,
    LoggerModule,
    PortalCoreModule
  ],
  controllers: [PortalAppointmentController, PortalHealthRecordController],
  providers: [PortalAppointmentService, PortalHealthRecordService],
  exports: [PortalAppointmentService]
})
export class CareModule {}
