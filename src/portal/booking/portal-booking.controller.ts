import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { PortalAppointmentResponseDto } from '../care/dto/response/portal-appointment-response.dto'
import { PortalBookingService } from './portal-booking.service'
import {
  BookingOptionsQueryDto,
  BookingOptionsResponseDto,
  BookingSearchQueryDto,
  BookingSearchResponseDto,
  SelfBookRequestDto
} from './dto/portal-booking.dto'

/** Asistente de autoagendamiento del portal (especialidad → profesional → sede → cupo → confirmación). */
@PatientPortalEndpoint()
@Controller('portal/booking')
export class PortalBookingController {
  constructor(private readonly bookingService: PortalBookingService) {}

  @Get('options')
  @HttpCode(200)
  @ApiOperation({ summary: 'Profesionales que agendan en línea una especialidad y política de reserva del paciente' })
  @ApiStandardResponse(BookingOptionsResponseDto, 200)
  @ApiStandardError()
  async options(@CurrentPatient() patient: PatientContext, @Query() query: BookingOptionsQueryDto): Promise<BookingOptionsResponseDto> {
    return this.bookingService.options(patient, query.specialtyId)
  }

  @Get('slots')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cupos libres reales (de un profesional o de todos los de la especialidad)' })
  @ApiStandardResponse(BookingSearchResponseDto, 200)
  @ApiStandardError()
  async slots(@CurrentPatient() patient: PatientContext, @Query() query: BookingSearchQueryDto): Promise<BookingSearchResponseDto> {
    return this.bookingService.search(patient, query)
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Reservar un cupo libre (atómico; tope de citas futuras por paciente)' })
  @ApiBody({ type: SelfBookRequestDto })
  @ApiStandardResponse(PortalAppointmentResponseDto, 201)
  @ApiStandardError()
  async book(@CurrentPatient() patient: PatientContext, @Body() dto: SelfBookRequestDto): Promise<PortalAppointmentResponseDto> {
    return this.bookingService.book(patient, dto)
  }
}
