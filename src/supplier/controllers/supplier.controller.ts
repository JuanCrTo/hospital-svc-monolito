import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { SUPPLIER_PERMISSIONS as P } from '../constants/supplier.constants'
import {
  ChangeSupplierStatusRequestDto,
  CreateSupplierContactRequestDto,
  CreateSupplierDocumentRequestDto,
  CreateSupplierEvaluationRequestDto,
  CreateSupplierRequestDto,
  ExpiringDocumentsQueryRequestDto,
  SupplierBankingRequestDto,
  SupplierExportQueryRequestDto,
  SupplierQueryRequestDto,
  UpdateSupplierContactRequestDto,
  UpdateSupplierRequestDto,
  VoidSupplierDocumentRequestDto
} from '../dto/request/supplier-request.dto'
import { SupplierActor } from '../interfaces/supplier.interface'
import { SupplierDocumentService } from '../services/supplier-document.service'
import { SupplierEvaluationService } from '../services/supplier-evaluation.service'
import { SupplierService } from '../services/supplier.service'

/** Proveedores del hospital activo del token (el hospital nunca viene del cliente). */
@ApiTags('Suppliers')
@ApiBearerAuth('JWT-auth')
@Controller('suppliers')
export class SupplierController {
  constructor(
    private readonly suppliers: SupplierService,
    private readonly documents: SupplierDocumentService,
    private readonly evaluations: SupplierEvaluationService
  ) {}

  private actor(ctx: AuthContext): SupplierActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
    return { userId: ctx.userId, tenantId: ctx.tenantId }
  }

  @Post()
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear un proveedor (código PRV- automático, NIT con DV DIAN validado)' })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateSupplierRequestDto) {
    return this.suppliers.create(dto, this.actor(ctx))
  }

  @Get()
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Buscar proveedores (texto, tipo, estado, alertas de documentos)' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query() query: SupplierQueryRequestDto) {
    return this.suppliers.list(query, this.actor(ctx))
  }

  @Get('export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar la búsqueda a CSV (auditado, sin datos bancarios)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(@CurrentUser() ctx: AuthContext, @Query() query: SupplierExportQueryRequestDto, @Res() res: Response): Promise<void> {
    const result = await this.suppliers.exportCsv(query, this.actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="proveedores.csv"')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Get('documents/expiring')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Alertas: documentos vencidos o por vencer en N días' })
  @ApiStandardError()
  expiring(@CurrentUser() ctx: AuthContext, @Query() query: ExpiringDocumentsQueryRequestDto) {
    return this.documents.expiring(query.days, this.actor(ctx))
  }

  @Get(':id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle del proveedor (cuenta bancaria enmascarada)' })
  @ApiStandardError()
  get(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.findById(id, this.actor(ctx))
  }

  @Patch(':id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Modificar datos del proveedor (no el NIT, el código ni la cuenta bancaria)' })
  @ApiStandardError()
  update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierRequestDto) {
    return this.suppliers.update(id, dto, this.actor(ctx))
  }

  @Patch(':id/status')
  @RequirePermission(P.STATUS)
  @ApiOperation({ summary: 'Activar, inactivar o bloquear (motivo obligatorio)' })
  @ApiStandardError()
  status(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeSupplierStatusRequestDto) {
    return this.suppliers.changeStatus(id, dto, this.actor(ctx))
  }

  @Get(':id/history')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial inmutable de estados' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.history(id, this.actor(ctx))
  }

  @Get(':id/banking')
  @RequirePermission(P.BANKING)
  @ApiOperation({ summary: 'Datos bancarios completos (permiso supplier:banking; lectura auditada)' })
  @ApiStandardError()
  getBanking(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.getBanking(id, this.actor(ctx))
  }

  @Put(':id/banking')
  @HttpCode(200)
  @RequirePermission(P.BANKING)
  @ApiOperation({ summary: 'Registrar o reemplazar los datos bancarios (auditado)' })
  @ApiStandardError()
  setBanking(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierBankingRequestDto) {
    return this.suppliers.setBanking(id, dto, this.actor(ctx))
  }

  @Get(':id/contacts')
  @RequirePermission(P.READ)
  @ApiStandardError()
  contacts(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.listContacts(id, this.actor(ctx))
  }

  @Post(':id/contacts')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  addContact(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateSupplierContactRequestDto) {
    return this.suppliers.createContact(id, dto, this.actor(ctx))
  }

  @Patch(':id/contacts/:contactId')
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  updateContact(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() dto: UpdateSupplierContactRequestDto
  ) {
    return this.suppliers.updateContact(id, contactId, dto, this.actor(ctx))
  }

  @Get(':id/documents')
  @RequirePermission(P.READ)
  @ApiStandardError()
  listDocuments(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.list(id, this.actor(ctx))
  }

  @Post(':id/documents')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiStandardError()
  addDocument(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateSupplierDocumentRequestDto) {
    return this.documents.create(id, dto, this.actor(ctx))
  }

  @Post(':id/documents/:docId/void')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Anular un documento (con motivo)' })
  @ApiStandardError()
  voidDocument(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @Body() dto: VoidSupplierDocumentRequestDto
  ) {
    return this.documents.void(id, docId, dto.reason, this.actor(ctx))
  }

  @Get(':id/evaluations')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Histórico de evaluaciones y promedios' })
  @ApiStandardError()
  listEvaluations(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.evaluations.list(id, this.actor(ctx))
  }

  @Post(':id/evaluations')
  @HttpCode(201)
  @RequirePermission(P.EVALUATE)
  @ApiOperation({ summary: 'Registrar una evaluación (criterios 1-5)' })
  @ApiStandardError()
  evaluate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateSupplierEvaluationRequestDto) {
    return this.evaluations.create(id, dto, this.actor(ctx))
  }
}
