import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { OverviewService } from './overview.service'
import { PortalOverviewResponseDto } from './dto/response/portal-overview-response.dto'

@PatientPortalEndpoint()
@Controller('portal/overview')
export class OverviewController {
  constructor(private readonly overviewService: OverviewService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Inicio del portal: próxima cita, saldo, notificaciones y trámites abiertos' })
  @ApiStandardResponse(PortalOverviewResponseDto, 200)
  @ApiStandardError()
  async overview(@CurrentPatient() patient: PatientContext): Promise<PortalOverviewResponseDto> {
    return this.overviewService.getOverview(patient)
  }
}
