import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { MAINTENANCE_PERMISSIONS as P } from '../constants/maintenance.constants'
import {
  AddChecklistItemRequestDto,
  AddPartRequestDto,
  CancelOrderRequestDto,
  CompleteOrderRequestDto,
  CreateCorrectiveOrderRequestDto,
  CreatePlanRequestDto,
  GeneratePreventiveRequestDto,
  OrderQueryRequestDto,
  PlanQueryRequestDto,
  RangeQueryRequestDto,
  ScheduleOrderRequestDto,
  UpdateChecklistItemRequestDto,
  UpdateOrderRequestDto,
  UpdatePlanRequestDto,
  UpsertSettingsRequestDto
} from '../dto/request/maintenance-request.dto'
import { MaintenanceOrderService, withoutCosts } from '../services/maintenance-order.service'
import { MaintenancePlanService } from '../services/maintenance-plan.service'
import { MaintenanceReportService } from '../services/maintenance-report.service'
import { toMaintenanceActor as actor } from '../utils/row.util'

/** Mantenimiento de equipos médicos de la sede activa (el hospital y la sede nunca vienen del cliente). */
@ApiTags('Maintenance')
@ApiBearerAuth('JWT-auth')
@Controller('maintenance')
export class MaintenanceController {
  constructor(
    private readonly plans: MaintenancePlanService,
    private readonly orders: MaintenanceOrderService,
    private readonly reports: MaintenanceReportService
  ) {}

  // ── Configuración ──
  @Get('settings')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Tope de aprobación de costos y tolerancia preventiva' })
  @ApiStandardError()
  settings(@CurrentUser() ctx: AuthContext) {
    return this.reports.settings(actor(ctx))
  }

  @Put('settings')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Configurar el tope de costo que exige aprobación (sin valor sembrado)' })
  @ApiStandardError()
  upsertSettings(@CurrentUser() ctx: AuthContext, @Body() dto: UpsertSettingsRequestDto) {
    return this.reports.upsertSettings(dto, actor(ctx))
  }

  // ── Planes preventivos ──
  @Post('plans')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear un plan preventivo (frecuencia en días o meses)' })
  @ApiStandardError()
  createPlan(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePlanRequestDto) {
    return this.plans.create(dto, actor(ctx))
  }

  @Get('plans')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar planes (por equipo, estado o vencidos a una fecha)' })
  @ApiStandardError()
  listPlans(@CurrentUser() ctx: AuthContext, @Query() query: PlanQueryRequestDto) {
    return this.plans.list(query, actor(ctx))
  }

  @Get('plans/:id')
  @RequirePermission(P.READ)
  @ApiStandardError()
  getPlan(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.plans.findOne(id, actor(ctx))
  }

  @Patch('plans/:id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Modificar o inactivar un plan' })
  @ApiStandardError()
  updatePlan(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePlanRequestDto) {
    return this.plans.update(id, dto, actor(ctx))
  }

  // ── Órdenes ──
  @Post('orders')
  @HttpCode(201)
  @RequirePermission(P.REQUEST)
  @ApiOperation({ summary: 'Solicitar un mantenimiento correctivo' })
  @ApiStandardError()
  requestCorrective(@CurrentUser() ctx: AuthContext, @Body() dto: CreateCorrectiveOrderRequestDto) {
    return this.orders.requestCorrective(dto, actor(ctx))
  }

  @Post('orders/generate-preventive')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Generar (idempotente) las órdenes preventivas de los planes vencidos' })
  @ApiStandardError()
  generate(@CurrentUser() ctx: AuthContext, @Body() dto: GeneratePreventiveRequestDto) {
    return this.orders.generatePreventive(dto, actor(ctx))
  }

  @Get('orders/mine')
  @RequirePermission(P.REQUEST)
  @ApiOperation({ summary: 'Mis solicitudes de mantenimiento (sin costos)' })
  @ApiStandardError()
  async mine(@CurrentUser() ctx: AuthContext, @Query() query: OrderQueryRequestDto) {
    const result = await this.orders.list(query, actor(ctx), true)
    return { ...result, items: result.items.map(withoutCosts) }
  }

  @Get('orders/mine/:id')
  @RequirePermission(P.REQUEST)
  @ApiStandardError()
  mineOne(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.findMine(id, actor(ctx))
  }

  @Get('orders')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar órdenes (auditado: incluye costos)' })
  @ApiStandardError()
  listOrders(@CurrentUser() ctx: AuthContext, @Query() query: OrderQueryRequestDto) {
    return this.orders.list(query, actor(ctx))
  }

  @Get('orders/:id')
  @RequirePermission(P.READ)
  @ApiStandardError()
  getOrder(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.findOne(id, actor(ctx))
  }

  @Patch('orders/:id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Actualizar responsable, prioridad, costos propios o lo realizado (orden abierta)' })
  @ApiStandardError()
  updateOrder(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOrderRequestDto) {
    return this.orders.update(id, dto, actor(ctx))
  }

  @Post('orders/:id/schedule')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Programar: fecha y técnico interno o proveedor externo' })
  @ApiStandardError()
  schedule(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ScheduleOrderRequestDto) {
    return this.orders.schedule(id, dto, actor(ctx))
  }

  @Post('orders/:id/start')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Iniciar (el equipo pasa a in_maintenance si hay inactividad)' })
  @ApiStandardError()
  start(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.start(id, actor(ctx))
  }

  @Post('orders/:id/complete')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Completar (el equipo vuelve a active; costos y downtime calculados)' })
  @ApiStandardError()
  complete(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteOrderRequestDto) {
    return this.orders.complete(id, dto, actor(ctx))
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Cancelar con motivo' })
  @ApiStandardError()
  cancel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelOrderRequestDto) {
    return this.orders.cancel(id, dto, actor(ctx))
  }

  @Post('orders/:id/approve-cost')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Aprobar el costo actual (persona distinta de quien solicitó y de quien completa)' })
  @ApiStandardError()
  approveCost(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.approveCost(id, actor(ctx))
  }

  @Post('orders/:id/parts')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  addPart(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddPartRequestDto) {
    return this.orders.addPart(id, dto, actor(ctx))
  }

  @Delete('orders/:id/parts/:partId')
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  removePart(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('partId', ParseUUIDPipe) partId: string) {
    return this.orders.removePart(id, partId, actor(ctx))
  }

  @Post('orders/:id/checklist')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  addChecklist(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddChecklistItemRequestDto) {
    return this.orders.addChecklistItem(id, dto, actor(ctx))
  }

  @Patch('orders/:id/checklist/:itemId')
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  updateChecklist(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateChecklistItemRequestDto
  ) {
    return this.orders.updateChecklistItem(id, itemId, dto, actor(ctx))
  }

  // ── Historial, indicadores, CSV ──
  @Get('equipment/:equipmentId/history')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial inmutable de mantenimientos del equipo' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('equipmentId', ParseUUIDPipe) equipmentId: string) {
    return this.reports.history(equipmentId, actor(ctx))
  }

  @Get('indicators')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Cumplimiento preventivo, MTTR y costo por equipo' })
  @ApiStandardError()
  indicators(@CurrentUser() ctx: AuthContext, @Query() query: RangeQueryRequestDto) {
    return this.reports.indicators(query, actor(ctx))
  }

  @Get('export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar órdenes a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async exportCsv(@CurrentUser() ctx: AuthContext, @Query() query: RangeQueryRequestDto, @Res() res: Response): Promise<void> {
    const result = await this.reports.exportCsv(query, actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="maintenance-${query.from}_${query.to}.csv"`)
    res.setHeader('X-Row-Count', String(result.rows))
    res.status(200).send(result.csv)
  }
}
