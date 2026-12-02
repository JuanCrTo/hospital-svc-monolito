import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { EmergencyCareService } from '../services/emergency-care.service'
import { CreateEmergencyVisitRequestDto } from '../dto/request/create-emergency-visit-request.dto'
import { CreateTriageRequestDto } from '../dto/request/create-triage-request.dto'
import { CancelVisitRequestDto, DispositionRequestDto, StartAttentionRequestDto } from '../dto/request/emergency-action-request.dto'
import { EmergencyMetricsQueryRequestDto, EmergencyVisitQueryRequestDto } from '../dto/request/emergency-query-request.dto'
import {
  EmergencyBoardItemResponseDto,
  EmergencyMetricsResponseDto,
  EmergencyVisitResponseDto,
  TriageResponseDto
} from '../dto/response/emergency-response.dto'

/** Servicio de urgencias de la sede activa. */
@ApiTags('Urgencias')
@ApiBearerAuth('JWT-auth')
@Controller('emergency')
export class EmergencyCareController {
  constructor(private readonly service: EmergencyCareService) {}

  @Post('visits')
  @HttpCode(201)
  @RequirePermission('emergency:write')
  @ApiOperation({ summary: 'Registrar llegada de un paciente a urgencias' })
  @ApiBody({ type: CreateEmergencyVisitRequestDto })
  @ApiStandardResponse(EmergencyVisitResponseDto, 201)
  @ApiStandardError()
  async register(@CurrentUser() ctx: AuthContext, @Body() dto: CreateEmergencyVisitRequestDto): Promise<EmergencyVisitResponseDto> {
    return this.service.register(dto, this.scope(ctx))
  }

  @RequireCareRelationship({ source: 'query' })
  @Get('visits')
  @HttpCode(200)
  @RequirePermission('emergency:read')
  @ApiOperation({ summary: 'Listar visitas de urgencias de la sede' })
  @ApiStandardResponse(EmergencyVisitResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: EmergencyVisitQueryRequestDto): Promise<EmergencyVisitResponseDto[]> {
    return this.service.list(this.scope(ctx), query)
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Get('visits/:id')
  @HttpCode(200)
  @RequirePermission('emergency:read')
  @ApiOperation({ summary: 'Detalle de la visita con historial de triage' })
  @ApiStandardResponse(EmergencyVisitResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<EmergencyVisitResponseDto> {
    return this.service.findById(id, this.scope(ctx))
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Get('visits/:id/triages')
  @HttpCode(200)
  @RequirePermission('emergency:read')
  @ApiOperation({ summary: 'Historial de clasificaciones de triage' })
  @ApiStandardResponse(TriageResponseDto, 200)
  @ApiStandardError()
  async listTriages(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<TriageResponseDto[]> {
    return this.service.listTriages(id, this.scope(ctx))
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Post('visits/:id/triages')
  @HttpCode(201)
  @RequirePermission('triage:write')
  @ApiOperation({ summary: 'Clasificar (o re-clasificar) triage según Resolución 5596 de 2015' })
  @ApiBody({ type: CreateTriageRequestDto })
  @ApiStandardResponse(EmergencyVisitResponseDto, 201)
  @ApiStandardError()
  async triage(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTriageRequestDto
  ): Promise<EmergencyVisitResponseDto> {
    return this.service.triage(id, dto, this.scope(ctx))
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Post('visits/:id/attention')
  @HttpCode(200)
  @RequirePermission('emergency:write')
  @ApiOperation({ summary: 'Iniciar atención médica (el profesional es el usuario autenticado)' })
  @ApiBody({ type: StartAttentionRequestDto })
  @ApiStandardResponse(EmergencyVisitResponseDto, 200)
  @ApiStandardError()
  async startAttention(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartAttentionRequestDto
  ): Promise<EmergencyVisitResponseDto> {
    return this.service.startAttention(id, dto, this.scope(ctx))
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Post('visits/:id/disposition')
  @HttpCode(200)
  @RequirePermission('emergency:write')
  @ApiOperation({ summary: 'Registrar disposición: observación o egreso (alta, hospitalización, remisión, etc.)' })
  @ApiBody({ type: DispositionRequestDto })
  @ApiStandardResponse(EmergencyVisitResponseDto, 200)
  @ApiStandardError()
  async dispose(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DispositionRequestDto
  ): Promise<EmergencyVisitResponseDto> {
    return this.service.dispose(id, dto, this.scope(ctx))
  }

  @RequireCareRelationship({ resource: 'emergency_visit' })
  @Post('visits/:id/cancel')
  @HttpCode(200)
  @RequirePermission('emergency:write')
  @ApiOperation({ summary: 'Anular una visita registrada por error' })
  @ApiBody({ type: CancelVisitRequestDto })
  @ApiStandardResponse(EmergencyVisitResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelVisitRequestDto
  ): Promise<EmergencyVisitResponseDto> {
    return this.service.cancel(id, dto, this.scope(ctx))
  }

  @Get('board')
  @HttpCode(200)
  @RequirePermission('emergency:read')
  @ApiOperation({ summary: 'Tablero de urgencias ordenado por nivel de triage y espera' })
  @ApiStandardResponse(EmergencyBoardItemResponseDto, 200)
  @ApiStandardError()
  async board(@CurrentUser() ctx: AuthContext): Promise<EmergencyBoardItemResponseDto[]> {
    return this.service.board(this.scope(ctx))
  }

  @Get('metrics')
  @HttpCode(200)
  @RequirePermission('emergency:read')
  @ApiOperation({ summary: 'Indicadores: visitas por nivel, tiempos de espera y cumplimiento del objetivo' })
  @ApiStandardResponse(EmergencyMetricsResponseDto, 200)
  @ApiStandardError()
  async metrics(@CurrentUser() ctx: AuthContext, @Query() query: EmergencyMetricsQueryRequestDto): Promise<EmergencyMetricsResponseDto> {
    return this.service.metrics(this.scope(ctx), query)
  }

  private scope(ctx: AuthContext) {
    return this.service.scope(ctx.tenantId, ctx.facilityId, ctx.userId)
  }
}
