import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import { PortalClinicalHistoryService } from '../services/portal-clinical-history.service'
import { PortalClinicalHistoryResponseDto } from '../dto/response/portal-clinical-history-response.dto'

@PatientPortalEndpoint()
@Controller('portal/clinical-history')
export class PortalClinicalHistoryController {
  constructor(private readonly historyService: PortalClinicalHistoryService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mi historia clínica: atenciones cerradas, diagnósticos, alergias, egresos e incapacidades' })
  @ApiStandardResponse(PortalClinicalHistoryResponseDto, 200)
  @ApiStandardError()
  async get(@CurrentPatient() patient: PatientContext): Promise<PortalClinicalHistoryResponseDto> {
    return this.historyService.getHistory(patient)
  }
}
