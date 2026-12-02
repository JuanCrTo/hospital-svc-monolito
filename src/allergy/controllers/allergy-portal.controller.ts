import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { AllergyService } from '../services/allergy.service'
import { PortalAllergyResponseDto } from '../dto/response/allergy-response.dto'

@PatientPortalEndpoint()
@Controller('portal/health')
export class AllergyPortalController {
  constructor(private readonly allergyService: AllergyService) {}

  @Get('allergies')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis alergias e intolerancias' })
  @ApiStandardResponse(PortalAllergyResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext): Promise<PortalAllergyResponseDto[]> {
    return this.allergyService.listForPortal(patient.tenantId, patient.patientId)
  }
}
