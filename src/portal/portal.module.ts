import { Module } from '@nestjs/common'
import { BillingModule } from 'src/billing/billing.module'
import { ContactModule } from 'src/contact/contact.module'
import { DirectoryModule } from 'src/directory/directory.module'
import { NotificationModule } from 'src/notification/notification.module'
import { PatientDocumentModule } from 'src/patient-document/patient-document.module'
import { PqrsModule } from 'src/pqrs/pqrs.module'
import { ServiceAuthorizationModule } from 'src/service-authorization/service-authorization.module'
import { PortalCoreModule } from './core/portal-core.module'
import { RegistrationModule } from './registration/registration.module'
import { ProfileModule } from './profile/profile.module'
import { CareModule } from './care/care.module'
import { OverviewModule } from './overview/overview.module'

/**
 * Parte externa del HIS (Portal del Paciente).
 *
 * - Submódulos propios del portal: registro, perfil, citas/historia y resumen.
 * - Módulos de dominio con cara de portal (`/portal/**`) y cara administrativa:
 *   directorio médico, facturación, autorizaciones, documentos, notificaciones, PQRS y contacto.
 */
@Module({
  imports: [
    PortalCoreModule,
    RegistrationModule,
    ProfileModule,
    CareModule,
    OverviewModule,
    DirectoryModule,
    BillingModule,
    ServiceAuthorizationModule,
    PatientDocumentModule,
    NotificationModule,
    PqrsModule,
    ContactModule
  ]
})
export class PortalModule {}
