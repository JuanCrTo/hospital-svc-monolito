import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PatientPortalGuard } from './guards/patient-portal.guard'
import { PortalPatientService } from './services/portal-patient.service'
import { PatientPortalRoleService } from './services/patient-portal-role.service'
import { PublicTenantService } from './services/public-tenant.service'

/** Infraestructura compartida por todos los endpoints del portal del paciente. */
@Module({
  imports: [TypeOrmModule.forFeature([PatientEntity])],
  providers: [PortalPatientService, PatientPortalGuard, PatientPortalRoleService, PublicTenantService],
  exports: [PortalPatientService, PatientPortalGuard, PatientPortalRoleService, PublicTenantService]
})
export class PortalCoreModule {}
