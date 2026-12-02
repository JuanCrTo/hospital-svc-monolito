import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { CancelAppointmentRequestDto } from 'src/appointment/dto/request/cancel-appointment-request.dto'
import { RescheduleAppointmentRequestDto } from 'src/appointment/dto/request/reschedule-appointment-request.dto'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import { PortalAppointmentService } from '../services/portal-appointment.service'
import { BookAppointmentRequestDto } from '../dto/request/book-appointment-request.dto'
import { PortalAppointmentQueryRequestDto } from '../dto/request/portal-care-query-request.dto'
import { PortalAppointmentResponseDto } from '../dto/response/portal-appointment-response.dto'

@PatientPortalEndpoint()
@Controller('portal/appointments')
export class PortalAppointmentController {
  constructor(private readonly portalAppointmentService: PortalAppointmentService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis citas (próximas, historial o todas)' })
  @ApiStandardResponse(PortalAppointmentResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: PortalAppointmentQueryRequestDto): Promise<PortalAppointmentResponseDto[]> {
    return this.portalAppointmentService.list(patient, query)
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Agendar una cita en un cupo disponible' })
  @ApiBody({ type: BookAppointmentRequestDto })
  @ApiStandardResponse(PortalAppointmentResponseDto, 201)
  @ApiStandardError()
  async book(@CurrentPatient() patient: PatientContext, @Body() dto: BookAppointmentRequestDto): Promise<PortalAppointmentResponseDto> {
    return this.portalAppointmentService.book(patient, dto)
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle de mi cita' })
  @ApiStandardResponse(PortalAppointmentResponseDto, 200)
  @ApiStandardError()
  async findOne(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<PortalAppointmentResponseDto> {
    return this.portalAppointmentService.findOne(patient, id)
  }

  @Patch(':id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancelar mi cita (hasta 2 horas antes)' })
  @ApiBody({ type: CancelAppointmentRequestDto })
  @ApiStandardResponse(PortalAppointmentResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAppointmentRequestDto
  ): Promise<PortalAppointmentResponseDto> {
    return this.portalAppointmentService.cancel(patient, id, dto)
  }

  @Patch(':id/reschedule')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reprogramar mi cita (hasta 2 horas antes)' })
  @ApiBody({ type: RescheduleAppointmentRequestDto })
  @ApiStandardResponse(PortalAppointmentResponseDto, 200)
  @ApiStandardError()
  async reschedule(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleAppointmentRequestDto
  ): Promise<PortalAppointmentResponseDto> {
    return this.portalAppointmentService.reschedule(patient, id, dto)
  }
}
