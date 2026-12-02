import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery } from '@nestjs/swagger'
import { AppointmentService } from './appointment.service'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateAppointmentRequestDto } from './dto/request/create-appointment-request.dto'
import { RescheduleAppointmentRequestDto } from './dto/request/reschedule-appointment-request.dto'
import { CancelAppointmentRequestDto } from './dto/request/cancel-appointment-request.dto'
import { CreateProviderScheduleRequestDto } from './dto/request/create-provider-schedule-request.dto'
import { UpdateProviderScheduleRequestDto } from './dto/request/update-provider-schedule-request.dto'
import { AppointmentResponseDto } from './dto/response/appointment-response.dto'
import { ProviderScheduleResponseDto } from './dto/response/provider-schedule-response.dto'
import { AppointmentStatus } from './model/appointment.entity'
import { StaffAvailabilityQueryRequestDto } from './dto/request/staff-availability-query-request.dto'
import { ProviderAvailabilityService } from 'src/directory/services/provider-availability.service'
import { ProviderAvailabilityResponseDto } from 'src/directory/dto/response/available-slot-response.dto'
import { CareAccessService } from 'src/care-access/care-access.service'
import { APPOINTMENT_MANAGE_PERMISSION } from 'src/care-access/care-access.constants'

@Controller('appointments')
export class AppointmentController {
  constructor(
    private readonly appointmentService: AppointmentService,
    private readonly careAccessService: CareAccessService,
    private readonly availabilityService: ProviderAvailabilityService
  ) {}

  /** Solo propio: gestionar la agenda de OTRO profesional exige appointment:manage. */
  private async assertCanManageSchedule(ctx: AuthContext, providerUserId: string): Promise<void> {
    if (providerUserId === ctx.userId) return
    if (!(await this.careAccessService.hasPermission(ctx, APPOINTMENT_MANAGE_PERMISSION))) {
      throw new ForbiddenException(`Managing another professional's schedule requires ${APPOINTMENT_MANAGE_PERMISSION}`)
    }
  }

  @ApiBearerAuth('JWT-auth')
  @Post()
  @HttpCode(201)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Book an appointment' })
  @ApiStandardResponse(AppointmentResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateAppointmentRequestDto): Promise<AppointmentResponseDto> {
    return this.appointmentService.createAppointment(dto, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @ApiBearerAuth('JWT-auth')
  @Get()
  @HttpCode(200)
  @RequirePermission('appointment:read')
  @ApiOperation({ summary: 'List appointments' })
  @ApiQuery({ name: 'patientId', required: false })
  @ApiQuery({ name: 'providerId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['scheduled', 'checked_in', 'cancelled', 'completed', 'no_show'] })
  @ApiQuery({ name: 'from', required: false, description: 'ISO date lower bound' })
  @ApiQuery({ name: 'to', required: false, description: 'ISO date upper bound' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  async findAll(
    @CurrentUser() ctx: AuthContext,
    @Query('patientId') patientId?: string,
    @Query('providerId') providerId?: string,
    @Query('status') status?: AppointmentStatus,
    @Query('from') from?: string,
    @Query('to') to?: string
  ): Promise<AppointmentResponseDto[]> {
    return this.appointmentService.findAll(ctx.tenantId, ctx.facilityId, { patientId, providerId, status, from, to })
  }

  @ApiBearerAuth('JWT-auth')
  @Get('availability')
  @HttpCode(200)
  @RequirePermission('appointment:read')
  @ApiOperation({ summary: 'Cupos libres de un profesional en la sede actual (mismas reglas que la reserva)' })
  @ApiStandardResponse(ProviderAvailabilityResponseDto, 200)
  @ApiStandardError()
  async availability(@CurrentUser() ctx: AuthContext, @Query() query: StaffAvailabilityQueryRequestDto): Promise<ProviderAvailabilityResponseDto> {
    const window = this.availabilityService.resolveWindow(query.from, query.to)
    return this.availabilityService.findAvailableSlots({
      tenantId: ctx.tenantId,
      providerUserId: query.providerId,
      facilityId: ctx.facilityId,
      ...window
    })
  }

  @ApiBearerAuth('JWT-auth')
  @Post('schedules')
  @HttpCode(201)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Create a provider schedule slot' })
  @ApiStandardResponse(ProviderScheduleResponseDto, 201)
  @ApiStandardError()
  async createSchedule(@CurrentUser() ctx: AuthContext, @Body() dto: CreateProviderScheduleRequestDto): Promise<ProviderScheduleResponseDto> {
    await this.assertCanManageSchedule(ctx, dto.providerId)
    return this.appointmentService.createSchedule(dto, ctx.tenantId, ctx.facilityId)
  }

  @ApiBearerAuth('JWT-auth')
  @Get('schedules')
  @HttpCode(200)
  @RequirePermission('appointment:read')
  @ApiOperation({ summary: 'List provider schedules' })
  @ApiQuery({ name: 'providerId', required: false })
  @ApiStandardResponse(ProviderScheduleResponseDto, 200)
  @ApiStandardError()
  async findSchedules(@CurrentUser() ctx: AuthContext, @Query('providerId') providerId?: string): Promise<ProviderScheduleResponseDto[]> {
    return this.appointmentService.findSchedules(ctx.tenantId, ctx.facilityId, providerId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch('schedules/:id')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Update a provider schedule' })
  @ApiStandardResponse(ProviderScheduleResponseDto, 200)
  @ApiStandardError()
  async updateSchedule(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProviderScheduleRequestDto
  ): Promise<ProviderScheduleResponseDto> {
    await this.assertCanManageSchedule(ctx, await this.appointmentService.findScheduleProvider(id, ctx.tenantId, ctx.facilityId))
    return this.appointmentService.updateSchedule(id, dto, ctx.tenantId, ctx.facilityId)
  }

  @ApiBearerAuth('JWT-auth')
  @Delete('schedules/:id')
  @HttpCode(204)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Delete a provider schedule' })
  @ApiStandardError()
  async deleteSchedule(@CurrentUser() ctx: AuthContext, @Param('id') id: string): Promise<void> {
    await this.assertCanManageSchedule(ctx, await this.appointmentService.findScheduleProvider(id, ctx.tenantId, ctx.facilityId))
    return this.appointmentService.deleteSchedule(id, ctx.tenantId, ctx.facilityId)
  }

  @ApiBearerAuth('JWT-auth')
  @Get(':id')
  @HttpCode(200)
  @RequirePermission('appointment:read')
  @ApiOperation({ summary: 'Get an appointment by ID' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id') id: string): Promise<AppointmentResponseDto> {
    return this.appointmentService.findById(id, ctx.tenantId, ctx.facilityId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch(':id/reschedule')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Reschedule an appointment' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  @ApiBody({ type: RescheduleAppointmentRequestDto })
  async reschedule(
    @CurrentUser() ctx: AuthContext,
    @Param('id') id: string,
    @Body() dto: RescheduleAppointmentRequestDto
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.reschedule(id, dto, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch(':id/cancel')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Cancel an appointment' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  @ApiBody({ type: CancelAppointmentRequestDto })
  async cancel(@CurrentUser() ctx: AuthContext, @Param('id') id: string, @Body() dto: CancelAppointmentRequestDto): Promise<AppointmentResponseDto> {
    return this.appointmentService.cancel(id, dto, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch(':id/check-in')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Check in an appointment' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  async checkIn(@CurrentUser() ctx: AuthContext, @Param('id') id: string): Promise<AppointmentResponseDto> {
    return this.appointmentService.checkIn(id, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch(':id/complete')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Cerrar una cita atendida (solo si el paciente llegó)' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  async complete(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointmentService.complete(id, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @ApiBearerAuth('JWT-auth')
  @Patch(':id/no-show')
  @HttpCode(200)
  @RequirePermission('appointment:write')
  @ApiOperation({ summary: 'Registrar inasistencia (solo después de la hora de la cita; libera el cupo)' })
  @ApiStandardResponse(AppointmentResponseDto, 200)
  @ApiStandardError()
  async noShow(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointmentService.markNoShow(id, ctx.tenantId, ctx.facilityId, ctx.userId)
  }
}
