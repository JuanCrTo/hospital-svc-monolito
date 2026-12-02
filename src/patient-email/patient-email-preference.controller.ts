import { Body, Controller, Get, HttpCode, Put } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { EmailPreferenceResponseDto, UpdateEmailPreferenceRequestDto } from './dto/email-preference.dto'
import { PatientEmailPreferenceService } from './patient-email-preference.service'

@PatientPortalEndpoint()
@Controller('portal/me/email-preferences')
export class PatientEmailPreferenceController {
  constructor(private readonly preferences: PatientEmailPreferenceService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mi preferencia de correos (resultados nuevos y citas)' })
  @ApiStandardResponse(EmailPreferenceResponseDto, 200)
  @ApiStandardError()
  async get(@CurrentPatient() patient: PatientContext): Promise<EmailPreferenceResponseDto> {
    return this.preferences.get(patient)
  }

  @Put()
  @HttpCode(200)
  @ApiOperation({ summary: 'Recibir o no correos de resultados nuevos y citas' })
  @ApiBody({ type: UpdateEmailPreferenceRequestDto })
  @ApiStandardResponse(EmailPreferenceResponseDto, 200)
  @ApiStandardError()
  async update(@CurrentPatient() patient: PatientContext, @Body() dto: UpdateEmailPreferenceRequestDto): Promise<EmailPreferenceResponseDto> {
    return this.preferences.update(patient, dto.emailOptOut)
  }
}
