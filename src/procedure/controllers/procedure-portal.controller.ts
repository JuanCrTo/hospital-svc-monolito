import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { ProcedureService } from '../services/procedure.service'
import { PortalProcedureResponseDto } from '../dto/response/procedure-response.dto'

@PatientPortalEndpoint()
@Controller('portal/health/procedures')
export class ProcedurePortalController {
  constructor(private readonly procedureService: ProcedureService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis procedimientos' })
  @ApiStandardResponse(PortalProcedureResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext): Promise<PortalProcedureResponseDto[]> {
    return this.procedureService.listForPatient(patient.tenantId, patient.patientId, patient.userId)
  }
}
