import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CATALOG_PERMISSIONS as P } from '../constants/catalog.constants'
import {
  CatalogItemExportQueryRequestDto,
  CatalogItemQueryRequestDto,
  CatalogTypeQueryRequestDto,
  ChangeCatalogItemStatusRequestDto,
  CreateCatalogItemRequestDto,
  CreateCatalogTypeRequestDto,
  ImportCatalogItemsRequestDto,
  UpdateCatalogItemRequestDto,
  UpdateCatalogTypeRequestDto,
  ValidateCatalogItemQueryRequestDto
} from '../dto/request/catalog-request.dto'
import { CatalogActor } from '../interfaces/catalog.interface'
import { CatalogImportService } from '../services/catalog-import.service'
import { CatalogItemService } from '../services/catalog-item.service'
import { CatalogTypeService } from '../services/catalog-type.service'

/** Catálogos del hospital activo del token (el hospital nunca viene del cliente). Las rutas fijas van antes de las paramétricas. */
@ApiTags('Catalogs')
@ApiBearerAuth('JWT-auth')
@Controller('catalogs')
export class CatalogController {
  constructor(
    private readonly types: CatalogTypeService,
    private readonly items: CatalogItemService,
    private readonly imports: CatalogImportService
  ) {}

  private actor(ctx: AuthContext): CatalogActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere el contexto del hospital')
    return { userId: ctx.userId, tenantId: ctx.tenantId }
  }

  // ── Tipos ────────────────────────────────────────────────────────────────

  @Get('types')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Tipos de catálogo (del sistema y propios) con su número de ítems' })
  @ApiStandardError()
  listTypes(@CurrentUser() ctx: AuthContext, @Query() query: CatalogTypeQueryRequestDto) {
    return this.types.list(query, this.actor(ctx))
  }

  @Post('types')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear un tipo de catálogo propio del hospital (con patrón de códigos opcional)' })
  @ApiStandardError()
  createType(@CurrentUser() ctx: AuthContext, @Body() dto: CreateCatalogTypeRequestDto) {
    return this.types.create(dto, this.actor(ctx))
  }

  @Get('types/:type')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de un tipo de catálogo' })
  @ApiStandardError()
  getType(@CurrentUser() ctx: AuthContext, @Param('type') type: string) {
    return this.types.get(type, this.actor(ctx))
  }

  @Patch('types/:type')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Modificar o inactivar un tipo propio (los del sistema son inmutables)' })
  @ApiStandardError()
  updateType(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Body() dto: UpdateCatalogTypeRequestDto) {
    return this.types.update(type, dto, this.actor(ctx))
  }

  // ── Ítems ────────────────────────────────────────────────────────────────

  @Get(':type/items')
  @RequirePermission(P.READ)
  @ApiOperation({
    summary: 'Ítems del catálogo (hospital + globales); effective=true devuelve solo los vigentes: pensado para validar y llenar listas'
  })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Query() query: CatalogItemQueryRequestDto) {
    return this.items.list(type, query, this.actor(ctx))
  }

  @Post(':type/items')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Agregar un ítem al catálogo (código en mayúsculas, único por tipo, según el patrón del tipo)' })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Body() dto: CreateCatalogItemRequestDto) {
    return this.items.create(type, dto, this.actor(ctx))
  }

  @Get(':type/items/export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar los ítems a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(
    @CurrentUser() ctx: AuthContext,
    @Param('type') type: string,
    @Query() query: CatalogItemExportQueryRequestDto,
    @Res() res: Response
  ): Promise<void> {
    const result = await this.items.exportCsv(type, query, this.actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="catalogo-${type}.csv"`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Post(':type/items/import')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Importar ítems desde CSV: todo o nada, idempotente, auditado (dryRun valida sin escribir)' })
  @ApiStandardError()
  import(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Body() dto: ImportCatalogItemsRequestDto) {
    return this.imports.import(type, dto, this.actor(ctx))
  }

  @Get(':type/validate')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: '¿Es este código un ítem vigente del catálogo? (para que otros módulos validen contra él)' })
  @ApiStandardError()
  validate(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Query() query: ValidateCatalogItemQueryRequestDto) {
    return this.items.validate(type, query.code, query.on, this.actor(ctx))
  }

  @Get(':type/items/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de un ítem' })
  @ApiStandardError()
  get(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.items.findById(type, id, this.actor(ctx))
  }

  @Patch(':type/items/:id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Modificar nombre, descripción, orden o vigencia (no el código); los ítems globales no se tocan' })
  @ApiStandardError()
  update(
    @CurrentUser() ctx: AuthContext,
    @Param('type') type: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCatalogItemRequestDto
  ) {
    return this.items.update(type, id, dto, this.actor(ctx))
  }

  @Patch(':type/items/:id/status')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Inactivar o reactivar un ítem (nunca se borra; motivo obligatorio)' })
  @ApiStandardError()
  status(
    @CurrentUser() ctx: AuthContext,
    @Param('type') type: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeCatalogItemStatusRequestDto
  ) {
    return this.items.setStatus(type, id, dto, this.actor(ctx))
  }

  @Get(':type/items/:id/history')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial inmutable de cambios del ítem' })
  @ApiStandardError()
  history(@CurrentUser() ctx: AuthContext, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.items.history(type, id, this.actor(ctx))
  }
}
