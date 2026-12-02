import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Query } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import { PortalHealthRecordService } from '../services/portal-health-record.service'
import { PortalDateRangeQueryRequestDto, PortalOrderQueryRequestDto } from '../dto/request/portal-care-query-request.dto'
import {
  PortalImagingStudyResponseDto,
  PortalLabResultResponseDto,
  PortalOrderDetailResponseDto,
  PortalOrderResponseDto,
  PortalPrescriptionResponseDto
} from '../dto/response/portal-health-record-response.dto'

@PatientPortalEndpoint()
@Controller('portal/health')
export class PortalHealthRecordController {
  constructor(private readonly healthRecordService: PortalHealthRecordService) {}

  @Get('orders')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis órdenes médicas (laboratorio e imágenes)' })
  @ApiStandardResponse(PortalOrderResponseDto, 200)
  @ApiStandardError()
  async orders(@CurrentPatient() patient: PatientContext, @Query() query: PortalOrderQueryRequestDto): Promise<PortalOrderResponseDto[]> {
    return this.healthRecordService.listOrders(patient, query)
  }

  @Get('orders/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle de mi orden con resultados validados y soportes' })
  @ApiStandardResponse(PortalOrderDetailResponseDto, 200)
  @ApiStandardError()
  async order(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<PortalOrderDetailResponseDto> {
    return this.healthRecordService.getOrder(patient, id)
  }

  @Get('lab-results')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis resultados de laboratorio' })
  @ApiStandardResponse(PortalLabResultResponseDto, 200)
  @ApiStandardError()
  async labResults(@CurrentPatient() patient: PatientContext, @Query() query: PortalDateRangeQueryRequestDto): Promise<PortalLabResultResponseDto[]> {
    return this.healthRecordService.listLabResults(patient, query)
  }

  @Get('imaging-studies')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis estudios de imágenes diagnósticas' })
  @ApiStandardResponse(PortalImagingStudyResponseDto, 200)
  @ApiStandardError()
  async imagingStudies(
    @CurrentPatient() patient: PatientContext,
    @Query() query: PortalDateRangeQueryRequestDto
  ): Promise<PortalImagingStudyResponseDto[]> {
    return this.healthRecordService.listImagingStudies(patient, query)
  }

  @Get('prescriptions')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis fórmulas médicas y medicamentos' })
  @ApiStandardResponse(PortalPrescriptionResponseDto, 200)
  @ApiStandardError()
  async prescriptions(@CurrentPatient() patient: PatientContext): Promise<PortalPrescriptionResponseDto[]> {
    return this.healthRecordService.listPrescriptions(patient)
  }
}
