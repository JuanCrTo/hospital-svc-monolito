import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PLATFORM_MODULES, PlatformModule } from '../constants/service-config.constants'
import {
  ChangeServiceStatusRequestDto,
  CreateServiceRequestDto,
  EffectiveModulesQueryRequestDto,
  ModuleHistoryQueryRequestDto,
  ServiceQueryRequestDto,
  SetModuleFlagRequestDto,
  SetScheduleRequestDto,
  UpdateServiceRequestDto
} from '../dto/request/service-config-request.dto'
import { ServiceConfigActor } from '../interfaces/service-config.interface'
import { HospitalServiceService } from '../services/hospital-service.service'
import { ModuleFlagService } from '../services/module-flag.service'

/** Configuración de servicios y módulos de la sede activa del token (el hospital y la sede nunca vienen del cliente). */
@ApiTags('Service config')
@ApiBearerAuth('JWT-auth')
@Controller('service-config')
export class ServiceConfigController {
  constructor(
    private readonly services: HospitalServiceService,
    private readonly modules: ModuleFlagService
  ) {}

  private actor(ctx: AuthContext): ServiceConfigActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
    if (!ctx.facilityId) throw new ForbiddenException('Se requiere una sede activa')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  @Post('services')
  @HttpCode(201)
  @RequirePermission('service_config:write')
  @ApiOperation({ summary: 'Habilitar un servicio en la sede actual (con horario opcional)' })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateServiceRequestDto) {
    return this.services.create(dto, this.actor(ctx))
  }

  @Get('services')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Listar los servicios de la sede actual' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query() query: ServiceQueryRequestDto) {
    return this.services.findAll(query, this.actor(ctx))
  }

  @Get('services/:id')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Detalle del servicio con su horario' })
  @ApiStandardError()
  findOne(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.services.findOne(id, this.actor(ctx))
  }

  @Get('services/:id/history')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Historial inmutable del servicio' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.services.history(id, this.actor(ctx))
  }

  @Patch('services/:id')
  @RequirePermission('service_config:write')
  @ApiOperation({ summary: 'Modificar los datos del servicio' })
  @ApiStandardError()
  update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateServiceRequestDto) {
    return this.services.update(id, dto, this.actor(ctx))
  }

  @Patch('services/:id/status')
  @RequirePermission('service_config:write')
  @ApiOperation({ summary: 'Activar o inactivar el servicio (motivo obligatorio al inactivar)' })
  @ApiStandardError()
  status(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeServiceStatusRequestDto) {
    return this.services.changeStatus(id, dto, this.actor(ctx))
  }

  @Put('services/:id/schedule')
  @RequirePermission('service_config:write')
  @ApiOperation({ summary: 'Reemplazar el horario de atención por día (sin solapes)' })
  @ApiStandardError()
  schedule(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetScheduleRequestDto) {
    return this.services.setSchedule(id, dto, this.actor(ctx))
  }

  @Get('modules')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Banderas de módulo del hospital y de la sede actual' })
  @ApiStandardError()
  listModules(@CurrentUser() ctx: AuthContext) {
    return this.modules.list(this.actor(ctx))
  }

  @Get('modules/effective')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Estado efectivo de los módulos para una sede (sin fila = activo; hospital apagado domina)' })
  @ApiStandardError()
  effective(@CurrentUser() ctx: AuthContext, @Query() query: EffectiveModulesQueryRequestDto) {
    return this.modules.effective(query, this.actor(ctx))
  }

  @Get('modules/history')
  @RequirePermission('service_config:read')
  @ApiOperation({ summary: 'Historial inmutable de activaciones y desactivaciones' })
  @ApiStandardError()
  moduleHistory(@CurrentUser() ctx: AuthContext, @Query() query: ModuleHistoryQueryRequestDto) {
    return this.modules.history(query, this.actor(ctx))
  }

  @Put('modules/:module')
  @RequirePermission('service_config:write')
  @ApiOperation({ summary: 'Activar o desactivar un módulo en el hospital o en la sede actual (motivo al desactivar)' })
  @ApiStandardError()
  setModule(@CurrentUser() ctx: AuthContext, @Param('module') module: string, @Body() dto: SetModuleFlagRequestDto) {
    if (!(PLATFORM_MODULES as readonly string[]).includes(module)) {
      throw new NotFoundException('Módulo desconocido')
    }
    return this.modules.set(module as PlatformModule, dto, this.actor(ctx))
  }
}
