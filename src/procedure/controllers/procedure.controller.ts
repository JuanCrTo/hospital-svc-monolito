import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ProcedureService } from '../services/procedure.service'
import { ProcedureActor } from '../interfaces/procedure.interface'
import { CreateProcedureRequestDto } from '../dto/request/create-procedure-request.dto'
import { ScheduleProcedureRequestDto } from '../dto/request/schedule-procedure-request.dto'
import { RecordConsentRequestDto } from '../dto/request/record-consent-request.dto'
import { ProcedureAgendaQueryRequestDto, ProcedureQueryRequestDto } from '../dto/request/procedure-query-request.dto'
import {
  CompleteProcedureRequestDto,
  CreateProcedureAddendumRequestDto,
  ProcedureReasonRequestDto,
  StartProcedureRequestDto
} from '../dto/request/procedure-action-request.dto'
import { ProcedureResponseDto } from '../dto/response/procedure-response.dto'

@ApiTags('Procedures')
@ApiBearerAuth('JWT-auth')
@Controller('clinical/procedures')
export class ProcedureController {
  constructor(private readonly procedureService: ProcedureService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Solicitar un procedimiento desde un encuentro abierto' })
  @ApiBody({ type: CreateProcedureRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateProcedureRequestDto): Promise<ProcedureResponseDto> {
    return this.procedureService.create(dto, this.actor(ctx))
  }

  @RequireCareRelationship({ source: 'query' })
  @Get()
  @HttpCode(200)
  @RequirePermission('procedure:read')
  @ApiOperation({ summary: 'Listar procedimientos de la sede (filtros por paciente, estado, profesional, fechas)' })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async findAll(@CurrentUser() ctx: AuthContext, @Query() query: ProcedureQueryRequestDto): Promise<ProcedureResponseDto[]> {
    return this.procedureService.findAll(this.actor(ctx), query)
  }

  @Get('agenda')
  @HttpCode(200)
  @RequirePermission('procedure:read')
  @ApiOperation({ summary: 'Agenda de procedimientos del día en la sede' })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async agenda(@CurrentUser() ctx: AuthContext, @Query() query: ProcedureAgendaQueryRequestDto): Promise<ProcedureResponseDto[]> {
    return this.procedureService.agenda(this.actor(ctx), query.date, query.professionalId)
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Get(':id')
  @HttpCode(200)
  @RequirePermission('procedure:read')
  @ApiOperation({ summary: 'Detalle del procedimiento con informe y adendas' })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ProcedureResponseDto> {
    return this.procedureService.findById(id, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Patch(':id/schedule')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Programar o reprogramar el procedimiento' })
  @ApiBody({ type: ScheduleProcedureRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async schedule(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleProcedureRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.schedule(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/consent')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Registrar el consentimiento informado' })
  @ApiBody({ type: RecordConsentRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async recordConsent(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordConsentRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.recordConsent(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/start')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Iniciar el procedimiento (exige consentimiento si aplica)' })
  @ApiBody({ type: StartProcedureRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async start(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartProcedureRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.start(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Registrar el informe y marcar como realizado (inmutable)' })
  @ApiBody({ type: CompleteProcedureRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async complete(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteProcedureRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.complete(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Suspender el procedimiento' })
  @ApiBody({ type: ProcedureReasonRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async suspend(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProcedureReasonRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.suspend(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Cancelar el procedimiento' })
  @ApiBody({ type: ProcedureReasonRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProcedureReasonRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.cancel(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'procedure' })
  @Post(':id/addenda')
  @HttpCode(201)
  @RequirePermission('procedure:write')
  @ApiOperation({ summary: 'Agregar una adenda al informe de un procedimiento realizado' })
  @ApiBody({ type: CreateProcedureAddendumRequestDto })
  @ApiStandardResponse(ProcedureResponseDto, 201)
  @ApiStandardError()
  async addAddendum(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateProcedureAddendumRequestDto
  ): Promise<ProcedureResponseDto> {
    return this.procedureService.addAddendum(id, dto, this.actor(ctx))
  }

  private actor(ctx: AuthContext): ProcedureActor {
    return { tenantId: ctx.tenantId, facilityId: ctx.facilityId, userId: ctx.userId }
  }
}
