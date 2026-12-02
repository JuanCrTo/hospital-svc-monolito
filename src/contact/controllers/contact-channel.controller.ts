import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ContactChannelService } from '../services/contact-channel.service'
import { EmergencyContactService } from '../services/emergency-contact.service'
import { CreateContactChannelRequestDto, UpdateContactChannelRequestDto } from '../dto/request/contact-channel-request.dto'
import { ContactChannelQueryRequestDto } from '../dto/request/contact-channel-query-request.dto'
import { ContactChannelResponseDto, EmergencyContactResponseDto } from '../dto/response/contact-response.dto'

@ApiTags('Contacto y emergencias')
@ApiBearerAuth('JWT-auth')
@Controller()
export class ContactChannelController {
  constructor(
    private readonly channelService: ContactChannelService,
    private readonly emergencyContactService: EmergencyContactService
  ) {}

  @Post('contact-channels')
  @HttpCode(201)
  @RequirePermission('contact:write')
  @ApiOperation({ summary: 'Publicar canal de contacto del hospital' })
  @ApiBody({ type: CreateContactChannelRequestDto })
  @ApiStandardResponse(ContactChannelResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateContactChannelRequestDto): Promise<ContactChannelResponseDto> {
    return this.channelService.create(dto, ctx.tenantId)
  }

  @Get('contact-channels')
  @HttpCode(200)
  @RequirePermission('contact:read')
  @ApiOperation({ summary: 'Listar canales de contacto (incluye inactivos)' })
  @ApiStandardResponse(ContactChannelResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: ContactChannelQueryRequestDto): Promise<ContactChannelResponseDto[]> {
    return this.channelService.list(ctx.tenantId, { ...query, includeInactive: true })
  }

  @Patch('contact-channels/:id')
  @HttpCode(200)
  @RequirePermission('contact:write')
  @ApiOperation({ summary: 'Actualizar canal de contacto' })
  @ApiBody({ type: UpdateContactChannelRequestDto })
  @ApiStandardResponse(ContactChannelResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContactChannelRequestDto
  ): Promise<ContactChannelResponseDto> {
    return this.channelService.update(id, dto, ctx.tenantId)
  }

  @Get('patients/:patientId/emergency-contacts')
  @HttpCode(200)
  @RequirePermission('patient:read')
  @ApiOperation({ summary: 'Contactos de emergencia de un paciente' })
  @ApiStandardResponse(EmergencyContactResponseDto, 200)
  @ApiStandardError()
  async emergencyContacts(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string
  ): Promise<EmergencyContactResponseDto[]> {
    return this.emergencyContactService.list(ctx.tenantId, patientId)
  }
}
