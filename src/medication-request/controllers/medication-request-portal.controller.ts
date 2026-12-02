import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { CreateMedicationRequestRequestDto, MedicationRequestQueryRequestDto } from '../dto/request/medication-request.dto'
import { MedicationRequestResponseDto, MedicationRequestWindowsResponseDto } from '../dto/response/medication-request-response.dto'
import { MedicationRequestService } from '../services/medication-request.service'

@PatientPortalEndpoint()
@Controller('portal/medication-requests')
export class MedicationRequestPortalController {
  constructor(private readonly service: MedicationRequestService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Pedir la renovación o la entrega de una de mis fórmulas' })
  @ApiStandardResponse(MedicationRequestResponseDto, 201)
  @ApiStandardError()
  create(@CurrentPatient() patient: PatientContext, @Body() dto: CreateMedicationRequestRequestDto): Promise<MedicationRequestResponseDto> {
    return this.service.create(patient, dto)
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis solicitudes de medicamentos' })
  @ApiStandardResponse(MedicationRequestResponseDto, 200)
  @ApiStandardError()
  list(@CurrentPatient() patient: PatientContext, @Query() query: MedicationRequestQueryRequestDto): Promise<MedicationRequestResponseDto[]> {
    return this.service.listMine(patient, query)
  }

  @Get('windows')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ventanas vigentes (días) para pedir entrega o renovación en mi hospital' })
  @ApiStandardResponse(MedicationRequestWindowsResponseDto, 200)
  @ApiStandardError()
  windows(@CurrentPatient() patient: PatientContext): Promise<MedicationRequestWindowsResponseDto> {
    return this.service.windows(patient.tenantId)
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancelar mi solicitud mientras esté pendiente' })
  @ApiStandardResponse(MedicationRequestResponseDto, 200)
  @ApiStandardError()
  cancel(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<MedicationRequestResponseDto> {
    return this.service.cancel(patient, id)
  }
}
