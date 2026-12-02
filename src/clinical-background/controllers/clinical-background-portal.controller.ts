import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { ClinicalBackgroundService } from '../services/clinical-background.service'
import { BackgroundSummaryResponseDto } from '../dto/response/background-response.dto'

@PatientPortalEndpoint()
@Controller('portal/health/background')
export class ClinicalBackgroundPortalController {
  constructor(private readonly backgroundService: ClinicalBackgroundService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis antecedentes clínicos agrupados por tipo' })
  @ApiStandardResponse(BackgroundSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentPatient() patient: PatientContext): Promise<BackgroundSummaryResponseDto> {
    return this.backgroundService.summaryForPortal(patient.patientId, patient.tenantId)
  }
}
