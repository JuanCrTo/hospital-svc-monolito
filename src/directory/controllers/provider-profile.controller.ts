import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ProviderDirectoryService } from '../services/provider-directory.service'
import { ProviderAvailabilityService } from '../services/provider-availability.service'
import { CreateProviderProfileRequestDto } from '../dto/request/create-provider-profile-request.dto'
import { UpdateProviderProfileRequestDto } from '../dto/request/update-provider-profile-request.dto'
import { ProviderDirectoryQueryRequestDto } from '../dto/request/provider-directory-query-request.dto'
import { ProviderAvailabilityQueryRequestDto } from '../dto/request/provider-availability-query-request.dto'
import { ProviderProfileResponseDto } from '../dto/response/provider-profile-response.dto'
import { ProviderAvailabilityResponseDto } from '../dto/response/available-slot-response.dto'

@ApiTags('Directorio - Profesionales')
@ApiBearerAuth('JWT-auth')
@Controller('directory/providers')
export class ProviderProfileController {
  constructor(
    private readonly providerDirectoryService: ProviderDirectoryService,
    private readonly availabilityService: ProviderAvailabilityService
  ) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('provider:write')
  @ApiOperation({ summary: 'Crear perfil profesional (con especialidades)' })
  @ApiBody({ type: CreateProviderProfileRequestDto })
  @ApiStandardResponse(ProviderProfileResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateProviderProfileRequestDto): Promise<ProviderProfileResponseDto> {
    return this.providerDirectoryService.create(dto, ctx.tenantId)
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('provider:read')
  @ApiOperation({ summary: 'Listar perfiles profesionales (incluye inactivos)' })
  @ApiStandardResponse(ProviderProfileResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: ProviderDirectoryQueryRequestDto): Promise<ProviderProfileResponseDto[]> {
    return this.providerDirectoryService.list(ctx.tenantId, { ...query, includeInactive: true })
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('provider:read')
  @ApiOperation({ summary: 'Obtener perfil profesional' })
  @ApiStandardResponse(ProviderProfileResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ProviderProfileResponseDto> {
    return this.providerDirectoryService.findById(id, ctx.tenantId, true)
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('provider:write')
  @ApiOperation({ summary: 'Actualizar perfil profesional' })
  @ApiBody({ type: UpdateProviderProfileRequestDto })
  @ApiStandardResponse(ProviderProfileResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProviderProfileRequestDto
  ): Promise<ProviderProfileResponseDto> {
    return this.providerDirectoryService.update(id, dto, ctx.tenantId)
  }

  @Get(':id/availability')
  @HttpCode(200)
  @RequirePermission('appointment:read')
  @ApiOperation({ summary: 'Cupos libres del profesional' })
  @ApiStandardResponse(ProviderAvailabilityResponseDto, 200)
  @ApiStandardError()
  async availability(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ProviderAvailabilityQueryRequestDto
  ): Promise<ProviderAvailabilityResponseDto> {
    const profile = await this.providerDirectoryService.findById(id, ctx.tenantId, true)
    const window = this.availabilityService.resolveWindow(query.from, query.to)
    return this.availabilityService.findAvailableSlots({
      tenantId: ctx.tenantId,
      providerUserId: profile.providerId,
      facilityId: query.facilityId,
      ...window
    })
  }
}
