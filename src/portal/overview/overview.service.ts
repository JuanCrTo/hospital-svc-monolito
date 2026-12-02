import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, Repository } from 'typeorm'
import { loadHiddenPortalDocumentIds } from 'src/clinical/confidentiality/clinical-confidentiality'
import { InvoiceService } from 'src/billing/services/invoice.service'
import { NotificationService } from 'src/notification/notification.service'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PQRS_OPEN_STATUSES } from 'src/pqrs/constants/pqrs.constants'
import { PqrsRequest } from 'src/pqrs/model/pqrs-request.entity'
import { PENDING_AUTHORIZATION_STATUSES } from 'src/service-authorization/constants/service-authorization.constants'
import { ServiceAuthorization } from 'src/service-authorization/model/service-authorization.entity'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { PortalAppointmentService } from '../care/services/portal-appointment.service'
import { PortalOverviewResponseDto } from './dto/response/portal-overview-response.dto'

@Injectable()
export class OverviewService {
  constructor(
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
    @InjectRepository(PqrsRequest)
    private readonly pqrsRepository: Repository<PqrsRequest>,
    @InjectRepository(ServiceAuthorization)
    private readonly authorizationRepository: Repository<ServiceAuthorization>,
    private readonly appointmentService: PortalAppointmentService,
    private readonly notificationService: NotificationService,
    private readonly invoiceService: InvoiceService,
    private readonly dataSource: DataSource
  ) {}

  async getOverview(patient: PatientContext): Promise<PortalOverviewResponseDto> {
    const scope = { tenantId: patient.tenantId, patientId: patient.patientId }
    const [profile, upcoming, unreadNotifications, billing, openPqrs, pendingAuthorizations] = await Promise.all([
      this.patientRepository.findOne({ where: { id: patient.patientId, tenantId: patient.tenantId }, select: { id: true, firstname: true } }),
      this.appointmentService.list(patient, { scope: 'upcoming', status: 'scheduled' }),
      loadHiddenPortalDocumentIds(this.dataSource.manager, patient.tenantId, patient.patientId).then(hidden =>
        this.notificationService.countUnread(patient.userId, patient.tenantId, hidden)
      ),
      this.invoiceService.summaryForPatient(patient.tenantId, patient.patientId),
      this.pqrsRepository.count({ where: { ...scope, status: In(PQRS_OPEN_STATUSES) } }),
      this.authorizationRepository.count({ where: { ...scope, status: In(PENDING_AUTHORIZATION_STATUSES) } })
    ])

    return {
      firstName: profile?.firstname,
      nextAppointment: upcoming[0] ?? null,
      upcomingAppointments: upcoming.length,
      unreadNotifications,
      billing,
      openPqrs,
      pendingAuthorizations
    }
  }
}
