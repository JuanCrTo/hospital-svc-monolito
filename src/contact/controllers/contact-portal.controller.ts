import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { EMERGENCY_GUIDANCE, NATIONAL_EMERGENCY_NUMBER } from '../constants/contact.constants'
import { ContactChannelService } from '../services/contact-channel.service'
import { EmergencyContactService } from '../services/emergency-contact.service'
import { ContactChannelQueryRequestDto } from '../dto/request/contact-channel-query-request.dto'
import { CreateEmergencyContactRequestDto, UpdateEmergencyContactRequestDto } from '../dto/request/emergency-contact-request.dto'
import { ContactChannelResponseDto, EmergencyContactResponseDto, EmergencyInfoResponseDto } from '../dto/response/contact-response.dto'

@PatientPortalEndpoint()
@Controller('portal/contact')
export class ContactPortalController {
  constructor(
    private readonly channelService: ContactChannelService,
    private readonly emergencyContactService: EmergencyContactService
  ) {}

  @Get('channels')
  @HttpCode(200)
  @ApiOperation({ summary: 'Canales de atención del hospital' })
  @ApiStandardResponse(ContactChannelResponseDto, 200)
  @ApiStandardError()
  async channels(@CurrentPatient() patient: PatientContext, @Query() query: ContactChannelQueryRequestDto): Promise<ContactChannelResponseDto[]> {
    return this.channelService.list(patient.tenantId, query)
  }

  @Get('emergency')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vista de emergencias: líneas del hospital, línea nacional y mis contactos' })
  @ApiStandardResponse(EmergencyInfoResponseDto, 200)
  @ApiStandardError()
  async emergency(@CurrentPatient() patient: PatientContext): Promise<EmergencyInfoResponseDto> {
    const [hospitalChannels, myEmergencyContacts] = await Promise.all([
      this.channelService.list(patient.tenantId, { emergencyOnly: true }),
      this.emergencyContactService.list(patient.tenantId, patient.patientId)
    ])
    return { nationalEmergencyNumber: NATIONAL_EMERGENCY_NUMBER, guidance: EMERGENCY_GUIDANCE, hospitalChannels, myEmergencyContacts }
  }

  @Get('emergency-contacts')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis contactos de emergencia' })
  @ApiStandardResponse(EmergencyContactResponseDto, 200)
  @ApiStandardError()
  async listContacts(@CurrentPatient() patient: PatientContext): Promise<EmergencyContactResponseDto[]> {
    return this.emergencyContactService.list(patient.tenantId, patient.patientId)
  }

  @Post('emergency-contacts')
  @HttpCode(201)
  @ApiOperation({ summary: 'Agregar contacto de emergencia (máximo 5)' })
  @ApiBody({ type: CreateEmergencyContactRequestDto })
  @ApiStandardResponse(EmergencyContactResponseDto, 201)
  @ApiStandardError()
  async createContact(
    @CurrentPatient() patient: PatientContext,
    @Body() dto: CreateEmergencyContactRequestDto
  ): Promise<EmergencyContactResponseDto> {
    return this.emergencyContactService.create(dto, patient.tenantId, patient.patientId)
  }

  @Patch('emergency-contacts/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Actualizar contacto de emergencia' })
  @ApiBody({ type: UpdateEmergencyContactRequestDto })
  @ApiStandardResponse(EmergencyContactResponseDto, 200)
  @ApiStandardError()
  async updateContact(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmergencyContactRequestDto
  ): Promise<EmergencyContactResponseDto> {
    return this.emergencyContactService.update(id, dto, patient.tenantId, patient.patientId)
  }

  @Delete('emergency-contacts/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Eliminar contacto de emergencia' })
  @ApiStandardResponse(null, 204)
  @ApiStandardError()
  async removeContact(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.emergencyContactService.remove(id, patient.tenantId, patient.patientId)
  }
}
