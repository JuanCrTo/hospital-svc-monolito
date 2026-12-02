import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Query } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { ReferralService } from '../services/referral.service'
import { PortalReferralQueryRequestDto } from '../dto/request/referral-query-request.dto'
import { ReferralResponseDto } from '../dto/response/referral-response.dto'

/** Consulta de mis remisiones (sin borradores). */
@PatientPortalEndpoint()
@Controller('portal/health/referrals')
export class ReferralPortalController {
  constructor(private readonly referralService: ReferralService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis remisiones' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: PortalReferralQueryRequestDto): Promise<ReferralResponseDto[]> {
    return this.referralService.listForPatient(patient.tenantId, patient.patientId, query)
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle de mi remisión y su contrarreferencia' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<ReferralResponseDto> {
    return this.referralService.findForPatient(id, patient.tenantId, patient.patientId, patient.userId)
  }
}
