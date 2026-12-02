import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PURCHASING_PERMISSIONS as P } from '../constants/purchasing.constants'
import {
  CreatePurchaseOrderDto,
  CreatePurchaseRequestDto,
  CreateReceiptDto,
  CreateTaxRateDto,
  DecisionDto,
  ListQueryDto,
  ReasonDto,
  UpdateSettingsDto
} from '../dto/request/purchasing-request.dto'
import { PurchaseOrderService } from '../services/purchase-order.service'
import { PurchaseReceiptService } from '../services/purchase-receipt.service'
import { PurchaseReportService } from '../services/purchase-report.service'
import { PurchaseRequestService } from '../services/purchase-request.service'
import { PurchaseSettingsService } from '../services/purchase-settings.service'
import { toPurchasingActor } from '../utils/purchasing.util'

/** Compras de la sede activa: solicitudes, órdenes, aprobación, recepción e indicadores. Los precios son sensibles: lecturas auditadas. */
@ApiTags('Purchasing')
@ApiBearerAuth('JWT-auth')
@Controller('purchasing')
export class PurchasingController {
  constructor(
    private readonly settings: PurchaseSettingsService,
    private readonly requests: PurchaseRequestService,
    private readonly orders: PurchaseOrderService,
    private readonly receipts: PurchaseReceiptService,
    private readonly reports: PurchaseReportService
  ) {}

  // ── Configuración ──────────────────────────────────────────────────────
  @Get('settings')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Tope de segunda aprobación configurado por el hospital' })
  @ApiStandardError()
  getSettings(@CurrentUser() ctx: AuthContext) {
    return this.settings.get(toPurchasingActor(ctx))
  }

  @Put('settings')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Configurar el tope: las órdenes con total mayor exigen un segundo aprobador' })
  @ApiStandardError()
  putSettings(@CurrentUser() ctx: AuthContext, @Body() dto: UpdateSettingsDto) {
    return this.settings.upsert(dto, toPurchasingActor(ctx))
  }

  @Get('tax-rates')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Impuestos configurados por el hospital' })
  @ApiStandardError()
  listTaxRates(@CurrentUser() ctx: AuthContext) {
    return this.settings.listTaxRates(toPurchasingActor(ctx))
  }

  @Post('tax-rates')
  @HttpCode(201)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Crear un impuesto (código y tasa inmutables)' })
  @ApiStandardError()
  createTaxRate(@CurrentUser() ctx: AuthContext, @Body() dto: CreateTaxRateDto) {
    return this.settings.createTaxRate(dto, toPurchasingActor(ctx))
  }

  @Post('tax-rates/:id/deactivate')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Desactivar un impuesto' })
  @ApiStandardError()
  deactivateTaxRate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.settings.setTaxRateActive(id, false, toPurchasingActor(ctx))
  }

  @Post('tax-rates/:id/activate')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Reactivar un impuesto' })
  @ApiStandardError()
  activateTaxRate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.settings.setTaxRateActive(id, true, toPurchasingActor(ctx))
  }

  // ── Solicitudes ────────────────────────────────────────────────────────
  @Post('requests')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear una solicitud de compra en la sede actual' })
  @ApiStandardError()
  createRequest(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePurchaseRequestDto) {
    return this.requests.create(dto, toPurchasingActor(ctx))
  }

  @Get('requests')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar solicitudes de la sede' })
  @ApiStandardError()
  listRequests(@CurrentUser() ctx: AuthContext, @Query() query: ListQueryDto) {
    return this.requests.list(query, toPurchasingActor(ctx))
  }

  @Get('requests/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de una solicitud' })
  @ApiStandardError()
  getRequest(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.requests.findOne(id, toPurchasingActor(ctx))
  }

  @Post('requests/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Anular una solicitud pendiente (motivo obligatorio)' })
  @ApiStandardError()
  cancelRequest(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.requests.cancel(id, dto.reason, toPurchasingActor(ctx))
  }

  // ── Órdenes ────────────────────────────────────────────────────────────
  @Post('orders')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear una orden de compra a un proveedor activo (opcionalmente desde una solicitud)' })
  @ApiStandardError()
  createOrder(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePurchaseOrderDto) {
    return this.orders.create(dto, toPurchasingActor(ctx))
  }

  @Get('orders')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar órdenes de la sede (auditado: incluye precios)' })
  @ApiStandardError()
  listOrders(@CurrentUser() ctx: AuthContext, @Query() query: ListQueryDto) {
    return this.orders.list(query, toPurchasingActor(ctx))
  }

  @Get('orders/export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar órdenes a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async exportOrders(@CurrentUser() ctx: AuthContext, @Query() query: ListQueryDto, @Res() res: Response): Promise<void> {
    const result = await this.reports.exportCsv(query, toPurchasingActor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="purchase-orders.csv"')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Get('indicators')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Cumplimiento de entrega y gasto por proveedor (auditado)' })
  @ApiStandardError()
  indicators(@CurrentUser() ctx: AuthContext, @Query() query: ListQueryDto) {
    return this.reports.indicators(query, toPurchasingActor(ctx))
  }

  @Get('orders/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de la orden con líneas, aprobaciones e historial (auditado)' })
  @ApiStandardError()
  getOrder(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.findOne(id, toPurchasingActor(ctx))
  }

  @Post('orders/:id/approve')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Aprobar (persona distinta de quien creó; sobre el tope se exige un segundo aprobador)' })
  @ApiStandardError()
  approve(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.orders.approve(id, dto.note, toPurchasingActor(ctx))
  }

  @Post('orders/:id/reject')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Rechazar una orden pendiente (queda anulada, con motivo)' })
  @ApiStandardError()
  reject(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.orders.reject(id, dto.reason, toPurchasingActor(ctx))
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Anular una orden pendiente o aprobada sin recepciones (motivo obligatorio)' })
  @ApiStandardError()
  cancel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.orders.cancel(id, dto.reason, toPurchasingActor(ctx))
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Cerrar una orden recibida (total o parcialmente) con motivo' })
  @ApiStandardError()
  close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.orders.close(id, dto.reason, toPurchasingActor(ctx))
  }

  // ── Recepciones y conciliación ─────────────────────────────────────────
  @Post('orders/:id/receipts')
  @HttpCode(201)
  @RequirePermission(P.RECEIVE)
  @ApiOperation({ summary: 'Registrar recepción parcial o total (idempotente; los medicamentos entran al inventario con su costo)' })
  @ApiStandardError()
  receive(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateReceiptDto) {
    return this.receipts.receive(id, dto, toPurchasingActor(ctx))
  }

  @Get('orders/:id/receipts')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Recepciones de la orden (auditado: incluye costos)' })
  @ApiStandardError()
  listReceipts(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.list(id, toPurchasingActor(ctx))
  }

  @Get('orders/:id/reconciliation')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Conciliación pedido vs recibido por línea (auditado)' })
  @ApiStandardError()
  reconciliation(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.reconciliation(id, toPurchasingActor(ctx))
  }
}
