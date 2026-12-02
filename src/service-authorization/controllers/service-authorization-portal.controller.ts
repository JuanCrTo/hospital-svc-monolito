import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { ServiceAuthorizationService } from '../service-authorization.service'
import { RequestAuthorizationRequestDto } from '../dto/request/request-authorization-request.dto'
import { AuthorizationQueryRequestDto } from '../dto/request/authorization-query-request.dto'
import { CancelAuthorizationRequestDto } from '../dto/request/authorization-decision-request.dto'
import { ServiceAuthorizationResponseDto } from '../dto/response/service-authorization-response.dto'

@PatientPortalEndpoint()
@Controller('portal/authorizations')
export class ServiceAuthorizationPortalController {
  constructor(private readonly authorizationService: ServiceAuthorizationService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Solicitar autorización de un servicio' })
  @ApiBody({ type: RequestAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 201)
  @ApiStandardError()
  async request(@CurrentPatient() patient: PatientContext, @Body() dto: RequestAuthorizationRequestDto): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.create({
      ...dto,
      tenantId: patient.tenantId,
      patientId: patient.patientId,
      requestedBy: patient.userId,
      channel: 'portal'
    })
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis solicitudes de autorización' })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: AuthorizationQueryRequestDto): Promise<ServiceAuthorizationResponseDto[]> {
    return this.authorizationService.list(patient.tenantId, { ...query, patientId: patient.patientId })
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle de mi solicitud de autorización' })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.findById(id, patient.tenantId, patient.patientId)
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Desistir de una solicitud pendiente' })
  @ApiBody({ type: CancelAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAuthorizationRequestDto
  ): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.cancel(id, dto, patient.tenantId, patient.patientId)
  }
}
