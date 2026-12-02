import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  ChangeEquipmentStatusRequestDto,
  CreateCertificationRequestDto,
  CreateEquipmentRequestDto,
  DecommissionEquipmentRequestDto,
  DepreciationQueryRequestDto,
  EquipmentAlertsQueryRequestDto,
  EquipmentQueryRequestDto,
  MoveEquipmentRequestDto,
  TransferEquipmentRequestDto,
  UpdateEquipmentRequestDto
} from '../dto/request/equipment-request.dto'
import { EquipmentActor } from '../interfaces/equipment.interface'
import { EquipmentCertificationService } from '../services/equipment-certification.service'
import { EquipmentService } from '../services/equipment.service'

/** Equipos médicos de la sede activa del token (el hospital y la sede nunca vienen del cliente). */
@ApiTags('Equipment')
@ApiBearerAuth('JWT-auth')
@Controller('equipment')
export class EquipmentController {
  constructor(
    private readonly equipment: EquipmentService,
    private readonly certifications: EquipmentCertificationService
  ) {}

  private actor(ctx: AuthContext): EquipmentActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
    if (!ctx.facilityId) throw new ForbiddenException('Se requiere una sede activa')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Registrar un equipo médico en la sede actual (el código EQ- lo asigna el sistema)' })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateEquipmentRequestDto) {
    return this.equipment.create(dto, this.actor(ctx))
  }

  @Get()
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Listar equipos con filtros (sin costos)' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query() query: EquipmentQueryRequestDto) {
    return this.equipment.findAll(query, this.actor(ctx))
  }

  @Get('export')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Exportar el inventario filtrado a CSV (con costos; auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(@CurrentUser() ctx: AuthContext, @Query() query: EquipmentQueryRequestDto, @Res() res: Response): Promise<void> {
    const result = await this.equipment.exportCsv(query, this.actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="equipment.csv"')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Get('alerts')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Próximos vencimientos de calibraciones/certificaciones y garantías (incluye lo vencido)' })
  @ApiStandardError()
  alerts(@CurrentUser() ctx: AuthContext, @Query() query: EquipmentAlertsQueryRequestDto) {
    return this.certifications.alerts(query.days, this.actor(ctx))
  }

  @Get(':id')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Hoja de vida con costos (lectura auditada)' })
  @ApiStandardError()
  findOne(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.findOne(id, this.actor(ctx))
  }

  @Get(':id/history')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Historial inmutable de estados, ubicación y traslados' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.history(id, this.actor(ctx))
  }

  @Get(':id/depreciation')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Depreciación lineal a una fecha (auditada)' })
  @ApiStandardError()
  depreciation(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: DepreciationQueryRequestDto) {
    return this.equipment.depreciation(id, query.asOf, this.actor(ctx))
  }

  @Patch(':id')
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Modificar datos de la hoja de vida' })
  @ApiStandardError()
  update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEquipmentRequestDto) {
    return this.equipment.update(id, dto, this.actor(ctx))
  }

  @Patch(':id/status')
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Cambiar estado: activo, en mantenimiento, fuera de servicio (motivo obligatorio para este último)' })
  @ApiStandardError()
  status(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeEquipmentStatusRequestDto) {
    return this.equipment.changeStatus(id, dto, this.actor(ctx))
  }

  @Post(':id/decommission')
  @HttpCode(200)
  @RequirePermission('equipment:decommission')
  @ApiOperation({ summary: 'Dar de baja (estado final, con motivo)' })
  @ApiStandardError()
  decommission(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecommissionEquipmentRequestDto) {
    return this.equipment.decommission(id, dto, this.actor(ctx))
  }

  @Patch(':id/location')
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Cambiar el consultorio del equipo dentro de la sede' })
  @ApiStandardError()
  move(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveEquipmentRequestDto) {
    return this.equipment.move(id, dto, this.actor(ctx))
  }

  @Post(':id/transfer')
  @HttpCode(200)
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Trasladar el equipo a otra sede del hospital (motivo obligatorio, auditado)' })
  @ApiStandardError()
  transfer(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferEquipmentRequestDto) {
    return this.equipment.transfer(id, dto, this.actor(ctx))
  }

  @Post(':id/certifications')
  @HttpCode(201)
  @RequirePermission('equipment:write')
  @ApiOperation({ summary: 'Registrar una calibración/certificación con su vencimiento' })
  @ApiStandardError()
  addCertification(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCertificationRequestDto) {
    return this.certifications.create(id, dto, this.actor(ctx))
  }

  @Get(':id/certifications')
  @RequirePermission('equipment:read')
  @ApiOperation({ summary: 'Calibraciones y certificaciones del equipo' })
  @ApiStandardError()
  listCertifications(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.certifications.list(id, this.actor(ctx))
  }
}
