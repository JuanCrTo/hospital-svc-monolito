import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { FollowUpPlanService } from '../services/follow-up-plan.service'
import { PortalFollowUpResponseDto } from '../dto/response/follow-up-response.dto'

/** Seguimiento visible para el propio paciente (solo lectura). */
@PatientPortalEndpoint()
@Controller('portal/health/follow-ups')
export class FollowUpPortalController {
  constructor(private readonly planService: FollowUpPlanService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis planes de seguimiento activos y próximas tareas' })
  @ApiStandardResponse(PortalFollowUpResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentPatient() patient: PatientContext): Promise<PortalFollowUpResponseDto> {
    return this.planService.portalSummary(patient.patientId, patient.tenantId, patient.userId)
  }
}
