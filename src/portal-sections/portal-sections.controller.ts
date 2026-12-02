import { Controller, Get, HttpCode } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PortalSectionsResponseDto } from './portal-sections-response.dto'
import { PortalSectionsService } from './portal-sections.service'

@PatientPortalEndpoint()
@Controller('portal/me/sections')
export class PortalSectionsController {
  constructor(private readonly sectionsService: PortalSectionsService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Secciones del menú del portal con contenido para el paciente (solo EXISTS)' })
  @ApiStandardResponse(PortalSectionsResponseDto, 200)
  @ApiStandardError()
  async sections(@CurrentPatient() patient: PatientContext): Promise<PortalSectionsResponseDto> {
    return this.sectionsService.forPatient(patient)
  }
}
