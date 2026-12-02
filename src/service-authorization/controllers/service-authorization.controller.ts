import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ServiceAuthorizationService } from '../service-authorization.service'
import { CreateAuthorizationRequestDto } from '../dto/request/create-authorization-request.dto'
import { StaffAuthorizationQueryRequestDto } from '../dto/request/authorization-query-request.dto'
import {
  ApproveAuthorizationRequestDto,
  CancelAuthorizationRequestDto,
  RejectAuthorizationRequestDto
} from '../dto/request/authorization-decision-request.dto'
import { ServiceAuthorizationResponseDto } from '../dto/response/service-authorization-response.dto'

@ApiTags('Autorizaciones')
@ApiBearerAuth('JWT-auth')
@Controller('authorizations')
export class ServiceAuthorizationController {
  constructor(private readonly authorizationService: ServiceAuthorizationService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('authorization:write')
  @ApiOperation({ summary: 'Radicar solicitud de autorización en nombre del paciente' })
  @ApiBody({ type: CreateAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateAuthorizationRequestDto): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.create({ ...dto, tenantId: ctx.tenantId, requestedBy: ctx.userId, channel: 'staff' })
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('authorization:read')
  @ApiOperation({ summary: 'Bandeja de solicitudes de autorización' })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: StaffAuthorizationQueryRequestDto): Promise<ServiceAuthorizationResponseDto[]> {
    return this.authorizationService.list(ctx.tenantId, query)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('authorization:read')
  @ApiOperation({ summary: 'Detalle de solicitud de autorización' })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.findById(id, ctx.tenantId)
  }

  @Post(':id/review')
  @HttpCode(200)
  @RequirePermission('authorization:write')
  @ApiOperation({ summary: 'Tomar la solicitud para revisión' })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async review(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.startReview(id, ctx.tenantId, ctx.userId)
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('authorization:write')
  @ApiOperation({ summary: 'Aprobar con el código y la vigencia de la EPS' })
  @ApiBody({ type: ApproveAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async approve(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveAuthorizationRequestDto
  ): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.approve(id, dto, ctx.tenantId, ctx.userId)
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('authorization:write')
  @ApiOperation({ summary: 'Rechazar solicitud' })
  @ApiBody({ type: RejectAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async reject(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectAuthorizationRequestDto
  ): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.reject(id, dto, ctx.tenantId, ctx.userId)
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('authorization:write')
  @ApiOperation({ summary: 'Cancelar solicitud pendiente' })
  @ApiBody({ type: CancelAuthorizationRequestDto })
  @ApiStandardResponse(ServiceAuthorizationResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAuthorizationRequestDto
  ): Promise<ServiceAuthorizationResponseDto> {
    return this.authorizationService.cancel(id, dto, ctx.tenantId)
  }
}
