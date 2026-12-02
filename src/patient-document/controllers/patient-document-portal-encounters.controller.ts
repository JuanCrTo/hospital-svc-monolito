import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PatientDocumentEncounterService } from '../services/patient-document-encounter.service'
import { PortalDocumentEncounterResponseDto } from '../dto/response/portal-document-encounter-response.dto'

@PatientPortalEndpoint()
@Controller('portal/document-encounters')
export class PatientDocumentPortalEncountersController {
  constructor(private readonly encounterService: PatientDocumentEncounterService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Atenciones con documentos ligados (para agrupar mis documentos)' })
  @ApiStandardResponse(PortalDocumentEncounterResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext): Promise<PortalDocumentEncounterResponseDto[]> {
    return this.encounterService.listForPortal(patient)
  }
}
