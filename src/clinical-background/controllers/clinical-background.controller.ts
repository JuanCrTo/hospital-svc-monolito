import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ClinicalBackgroundService } from '../services/clinical-background.service'
import { BackgroundActor } from '../interfaces/clinical-background.interface'
import {
  BackgroundQueryRequestDto,
  CreateBackgroundRequestDto,
  UpdateBackgroundRequestDto,
  VoidBackgroundRequestDto
} from '../dto/request/background-request.dto'
import { BackgroundResponseDto, BackgroundVersionResponseDto, BackgroundSummaryResponseDto } from '../dto/response/background-response.dto'

/** Antecedentes clínicos del paciente (parte asistencial). */
@ApiTags('Clinical Background')
@ApiBearerAuth('JWT-auth')
@RequireCareRelationship()
@Controller('patients/:patientId/background')
export class ClinicalBackgroundController {
  constructor(private readonly backgroundService: ClinicalBackgroundService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission('background:read')
  @ApiOperation({ summary: 'Listar antecedentes del paciente (filtros por tipo y estado)' })
  @ApiStandardResponse(BackgroundResponseDto, 200)
  @ApiStandardError()
  async list(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: BackgroundQueryRequestDto
  ): Promise<BackgroundResponseDto[]> {
    return this.backgroundService.list(patientId, query, this.actor(ctx))
  }

  @Get('summary')
  @HttpCode(200)
  @RequirePermission('background:read')
  @ApiOperation({ summary: 'Resumen de antecedentes vigentes agrupado por tipo' })
  @ApiStandardResponse(BackgroundSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentUser() ctx: AuthContext, @Param('patientId', ParseUUIDPipe) patientId: string): Promise<BackgroundSummaryResponseDto> {
    return this.backgroundService.summary(patientId, this.actor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('background:read')
  @ApiOperation({ summary: 'Detalle de un antecedente' })
  @ApiStandardResponse(BackgroundResponseDto, 200)
  @ApiStandardError()
  async findById(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<BackgroundResponseDto> {
    return this.backgroundService.findById(patientId, id, this.actor(ctx))
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('background:write')
  @ApiOperation({ summary: 'Registrar antecedente' })
  @ApiBody({ type: CreateBackgroundRequestDto })
  @ApiStandardResponse(BackgroundResponseDto, 201)
  @ApiStandardError()
  async create(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: CreateBackgroundRequestDto
  ): Promise<BackgroundResponseDto> {
    return this.backgroundService.create(patientId, dto, this.actor(ctx))
  }

  @Get(':id/history')
  @HttpCode(200)
  @RequirePermission('background:read')
  @ApiOperation({ summary: 'Historial de versiones de un antecedente' })
  @ApiStandardResponse(BackgroundVersionResponseDto, 200)
  @ApiStandardError()
  async history(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<BackgroundVersionResponseDto[]> {
    return this.backgroundService.history(patientId, id, this.actor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('background:write')
  @ApiOperation({ summary: 'Actualizar estado o notas de un antecedente' })
  @ApiBody({ type: UpdateBackgroundRequestDto })
  @ApiStandardResponse(BackgroundResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBackgroundRequestDto
  ): Promise<BackgroundResponseDto> {
    return this.backgroundService.update(patientId, id, dto, this.actor(ctx))
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('background:write')
  @ApiOperation({ summary: 'Anular antecedente (soft-delete con motivo)' })
  @ApiBody({ type: VoidBackgroundRequestDto })
  @ApiStandardResponse(BackgroundResponseDto, 200)
  @ApiStandardError()
  async void(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidBackgroundRequestDto
  ): Promise<BackgroundResponseDto> {
    return this.backgroundService.void(patientId, id, dto, this.actor(ctx))
  }

  private actor(ctx: AuthContext): BackgroundActor {
    return { userId: ctx.userId, tenantId: ctx.tenantId }
  }
}
