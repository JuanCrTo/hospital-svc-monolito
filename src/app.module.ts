import { Module } from '@nestjs/common'
import { AppController } from './app.controller'
import { AppService } from './app.service'
import { DoctorModule } from './doctor/doctor.module'
import { UserModule } from './user/user.module'
import { NurseModule } from './nurse/nurse.module'
import { PatientModule } from './patient/patient.module'
import { AppointmentModule } from './appointment/appointment.module'
import { ClinicalModule } from './clinical/clinical.module'
import { OrderModule } from './order/order.module'
import { MedicalRecordModule } from './medical-record/medical-record.module'
import { MedicineModule } from './medicine/medicine.module'
import { AuthModule } from './auth/auth.module'
import { ConfigModule } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'
import { TypeOrmConfigService } from './typeorm-config/typeorm-config.service'
import { EmailModule } from './email/email.module'
import { MailgunWebhookModule } from './email/webhooks/mailgun-webhook.module'
import { PdfModule } from './pdf/pdf.module'
import { RabbitMQModule } from './rabbitmq/rabbitmq.module'
import { PortalSectionsModule } from './portal-sections/portal-sections.module'
import { MedicationRequestModule } from './medication-request/medication-request.module'
import { LoggerModule } from './common/logging/logger.module'
import { HealthModule } from './health/health.module'
import { IamModule } from './iam/iam.module'
import { RlsModule } from './common/rls/rls.module'
import { PharmacyModule } from './pharmacy/pharmacy.module'
import { HospitalizationModule } from './hospitalization/hospitalization.module'
import { PortalModule } from './portal/portal.module'
import { PortalBookingModule } from './portal/booking/portal-booking.module'
import { PortalClinicalHistoryModule } from './portal/clinical-history/portal-clinical-history.module'
import { ClinicalBackgroundModule } from './clinical-background/clinical-background.module'
import { AllergyModule } from './allergy/allergy.module'
import { ReferralModule } from './referral/referral.module'
import { EmergencyCareModule } from './emergency-care/emergency-care.module'
import { ProcedureModule } from './procedure/procedure.module'
import { PatientFollowUpModule } from './patient-follow-up/patient-follow-up.module'
import { EmployeeModule } from './employee/employee.module'
import { PayrollModule } from './payroll/payroll.module'
import { RoomModule } from './room/room.module'
import { MaintenanceModule } from './maintenance/maintenance.module'
import { PurchasingModule } from './purchasing/purchasing.module'
import { ReportsModule } from './reports/reports.module'
import { IndicatorsModule } from './indicators/indicators.module'
import { AdminDashboardModule } from './admin-dashboard/admin-dashboard.module'
import { EquipmentModule } from './equipment/equipment.module'
import { ServiceConfigModule } from './service-config/service-config.module'
import { SupplierModule } from './supplier/supplier.module'
import { CatalogModule } from './catalog/catalog.module'
import { HospitalParametersModule } from './hospital-parameters/hospital-parameters.module'
import { LabModule } from './lab/lab.module'
import { PayerModule } from './payer/payer.module'
import { AgreementModule } from './agreement/agreement.module'
import { ReceivableModule } from './receivable/receivable.module'
import { ClaimsAuditModule } from './claims-audit/claims-audit.module'
import { AuditTrailModule } from './audit-trail/audit-trail.module'
import { StorageMonitorModule } from './storage-monitor/storage-monitor.module'
import { PatientEmailModule } from './patient-email/patient-email.module'
import { CareAccessModule } from './care-access/care-access.module'
import { ShiftModule } from './shift/shift.module'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env']
    }),
    TypeOrmModule.forRootAsync({ useClass: TypeOrmConfigService }),
    RlsModule,
    LoggerModule,
    HealthModule,
    IamModule,
    DoctorModule,
    UserModule,
    NurseModule,
    PatientModule,
    AppointmentModule,
    ClinicalModule,
    OrderModule,
    PharmacyModule,
    HospitalizationModule,
    PortalModule,
    PortalBookingModule,
    PortalClinicalHistoryModule,
    ClinicalBackgroundModule,
    AllergyModule,
    ReferralModule,
    EmergencyCareModule,
    ProcedureModule,
    PatientFollowUpModule,
    EmployeeModule,
    PayrollModule,
    ShiftModule,
    RoomModule,
    MaintenanceModule,
    PurchasingModule,
    ReportsModule,
    IndicatorsModule,
    AdminDashboardModule,
    EquipmentModule,
    ServiceConfigModule,
    SupplierModule,
    CatalogModule,
    HospitalParametersModule,
    LabModule,
    PayerModule,
    AgreementModule,
    ReceivableModule,
    ClaimsAuditModule,
    AuditTrailModule,
    StorageMonitorModule,
    PatientEmailModule,
    CareAccessModule,
    MedicalRecordModule,
    MedicineModule,
    AuthModule,
    EmailModule,
    MailgunWebhookModule,
    PdfModule,
    RabbitMQModule,
    PortalSectionsModule,
    MedicationRequestModule
  ],
  controllers: [AppController],
  providers: [AppService]
})
export class AppModule {}
