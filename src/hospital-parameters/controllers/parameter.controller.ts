import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PARAMETER_PERMISSIONS as P } from '../constants/parameter.constants'
import {
  ApplyParameterCatalogRequestDto,
  ApproveParameterChangeRequestDto,
  CreateParameterChangeRequestDto,
  CreateParameterDefinitionRequestDto,
  EffectiveParameterQueryRequestDto,
  HospitalProfileRequestDto,
  ParameterChangeRequestQueryDto,
  ParameterDefinitionQueryRequestDto,
  ParameterValuesQueryRequestDto,
  RejectParameterChangeRequestDto,
  SetParameterValueRequestDto,
  UpdateParameterDefinitionRequestDto
} from '../dto/request/parameter-request.dto'
import { ParameterActor } from '../interfaces/parameter.interface'
import { HospitalProfileService } from '../services/hospital-profile.service'
import { ParameterRequestService } from '../services/parameter-request.service'
import { ParameterService } from '../services/parameter.service'

/** Parámetros y perfil institucional del hospital activo del token (el hospital nunca viene del cliente). */
@ApiTags('Hospital parameters')
@ApiBearerAuth('JWT-auth')
@Controller('parameters')
export class ParameterController {
  constructor(
    private readonly parameters: ParameterService,
    private readonly requests: ParameterRequestService,
    private readonly profile: HospitalProfileService
  ) {}

  private actor(ctx: AuthContext): ParameterActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  // ── Perfil institucional ──
  @Get('profile')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Perfil institucional del hospital' })
  @ApiStandardError()
  getProfile(@CurrentUser() ctx: AuthContext) {
    return this.profile.get(this.actor(ctx))
  }

  @Put('profile')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Registrar o modificar el perfil institucional (NIT con DV, REPS, zona horaria IANA; motivo al modificar)' })
  @ApiStandardError()
  saveProfile(@CurrentUser() ctx: AuthContext, @Body() dto: HospitalProfileRequestDto) {
    return this.profile.save(dto, this.actor(ctx))
  }

  @Get('profile/history')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial inmutable de versiones del perfil' })
  @ApiStandardError()
  profileHistory(@CurrentUser() ctx: AuthContext) {
    return this.profile.history(this.actor(ctx))
  }

  // ── Valor efectivo ──
  @Get('effective')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Valor efectivo (sede → hospital → defecto); sin code devuelve todos los parámetros activos' })
  @ApiStandardError()
  effective(@CurrentUser() ctx: AuthContext, @Query() query: EffectiveParameterQueryRequestDto) {
    return this.parameters.effective(query, this.actor(ctx))
  }

  // ── Solicitudes de cambio (parámetros sensibles) ──
  @Get('change-requests')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Solicitudes de cambio de parámetros sensibles' })
  @ApiStandardError()
  listRequests(@CurrentUser() ctx: AuthContext, @Query() query: ParameterChangeRequestQueryDto) {
    return this.requests.list(query, this.actor(ctx))
  }

  @Get('change-requests/:requestId')
  @RequirePermission(P.READ)
  @ApiStandardError()
  getRequest(@CurrentUser() ctx: AuthContext, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.requests.get(requestId, this.actor(ctx))
  }

  @Post('change-requests/:requestId/approve')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Aprobar el cambio (otra persona distinta de quien lo propuso); aplica el valor' })
  @ApiStandardError()
  approve(@CurrentUser() ctx: AuthContext, @Param('requestId', ParseUUIDPipe) requestId: string, @Body() dto: ApproveParameterChangeRequestDto) {
    return this.requests.approve(requestId, dto.note, this.actor(ctx))
  }

  @Post('change-requests/:requestId/reject')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Rechazar el cambio (motivo obligatorio)' })
  @ApiStandardError()
  reject(@CurrentUser() ctx: AuthContext, @Param('requestId', ParseUUIDPipe) requestId: string, @Body() dto: RejectParameterChangeRequestDto) {
    return this.requests.reject(requestId, dto.note, this.actor(ctx))
  }

  @Post('change-requests/:requestId/cancel')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Cancelar la propia solicitud pendiente' })
  @ApiStandardError()
  cancel(@CurrentUser() ctx: AuthContext, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.requests.cancel(requestId, this.actor(ctx))
  }

  // ── Plantilla de parámetros conocidos ──
  @Get('catalog')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Parámetros que el sistema lee por código, con su defecto y si el hospital ya los definió' })
  @ApiStandardError()
  catalog(@CurrentUser() ctx: AuthContext) {
    return this.parameters.catalog(this.actor(ctx))
  }

  @Post('catalog/apply')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear desde la plantilla los parámetros conocidos que falten (código exacto y defecto; no duplica)' })
  @ApiStandardError()
  applyCatalog(@CurrentUser() ctx: AuthContext, @Body() dto: ApplyParameterCatalogRequestDto) {
    return this.parameters.applyCatalog(dto.codes, this.actor(ctx))
  }

  // ── Definiciones y valores ──
  @Post('definitions')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Definir un parámetro (tipo, alcance, validaciones, sensible); sin valores de negocio sembrados' })
  @ApiStandardError()
  createDefinition(@CurrentUser() ctx: AuthContext, @Body() dto: CreateParameterDefinitionRequestDto) {
    return this.parameters.createDefinition(dto, this.actor(ctx))
  }

  @Get('definitions')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Buscar definiciones de parámetros' })
  @ApiStandardError()
  listDefinitions(@CurrentUser() ctx: AuthContext, @Query() query: ParameterDefinitionQueryRequestDto) {
    return this.parameters.listDefinitions(query, this.actor(ctx))
  }

  @Get('definitions/:id')
  @RequirePermission(P.READ)
  @ApiStandardError()
  getDefinition(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.parameters.getDefinition(id, this.actor(ctx))
  }

  @Patch('definitions/:id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Modificar una definición (código, tipo y alcance son inmutables; validaciones solo sin valores)' })
  @ApiStandardError()
  updateDefinition(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateParameterDefinitionRequestDto) {
    return this.parameters.updateDefinition(id, dto, this.actor(ctx))
  }

  @Put('definitions/:id/value')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Asignar el valor (nueva versión inmutable con motivo); los sensibles usan solicitud de cambio' })
  @ApiStandardError()
  setValue(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetParameterValueRequestDto) {
    return this.parameters.setValue(id, dto, this.actor(ctx))
  }

  @Get('definitions/:id/values')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial inmutable de valores (autor, motivo, aprobador, vigencia); lectura de sensibles auditada' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: ParameterValuesQueryRequestDto) {
    return this.parameters.history(id, query, this.actor(ctx))
  }

  @Post('definitions/:id/change-requests')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Proponer el cambio de un parámetro sensible (lo aprueba otra persona)' })
  @ApiStandardError()
  createRequest(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateParameterChangeRequestDto) {
    return this.requests.create(id, dto, this.actor(ctx))
  }
}
