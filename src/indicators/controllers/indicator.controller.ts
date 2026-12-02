import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { INDICATOR_PERMISSIONS as P } from '../constants/indicator.constants'
import {
  AlertQueryRequestDto,
  CreateDefinitionRequestDto,
  CreateTargetRequestDto,
  EffectiveTargetQueryRequestDto,
  RunSnapshotsRequestDto,
  SeriesQueryRequestDto,
  SnapshotQueryRequestDto,
  TargetQueryRequestDto,
  UpdateDefinitionRequestDto
} from '../dto/request/indicator-request.dto'
import { IndicatorDefinitionService } from '../services/indicator-definition.service'
import { IndicatorSnapshotService } from '../services/indicator-snapshot.service'
import { IndicatorTargetService } from '../services/indicator-target.service'
import { toIndicatorActor as actor } from '../utils/indicator.util'

/** Indicadores de gestión del hospital (el hospital y la sede nunca vienen del cliente). */
@ApiTags('Indicators')
@ApiBearerAuth('JWT-auth')
@Controller('indicators')
export class IndicatorController {
  constructor(
    private readonly definitions: IndicatorDefinitionService,
    private readonly targets: IndicatorTargetService,
    private readonly snapshots: IndicatorSnapshotService
  ) {}

  @Get('sources')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Fuentes de cálculo registradas y si están disponibles en esta instalación' })
  @ApiStandardError()
  sources() {
    return this.definitions.listSources()
  }

  // ── Definiciones ──
  @Post('definitions')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear un indicador sobre una fuente registrada' })
  @ApiStandardError()
  createDefinition(@CurrentUser() ctx: AuthContext, @Body() dto: CreateDefinitionRequestDto) {
    return this.definitions.create(dto, actor(ctx))
  }

  @Get('definitions')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar indicadores' })
  @ApiStandardError()
  listDefinitions(@CurrentUser() ctx: AuthContext, @Query('active') active?: string, @Query('source') source?: string) {
    return this.definitions.list({ active: active === undefined ? undefined : active === 'true', source }, actor(ctx))
  }

  @Get('definitions/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de un indicador' })
  @ApiStandardError()
  getDefinition(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.definitions.findOne(id, actor(ctx))
  }

  @Patch('definitions/:id')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Renombrar, describir o inactivar un indicador (código, fuente, unidad y sentido son inmutables)' })
  @ApiStandardError()
  updateDefinition(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDefinitionRequestDto) {
    return this.definitions.update(id, dto, actor(ctx))
  }

  @Get('definitions/:id/series')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Serie histórica de un indicador en una sede con su tendencia' })
  @ApiStandardError()
  series(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: SeriesQueryRequestDto) {
    return this.snapshots.series(id, q, actor(ctx))
  }

  // ── Metas ──
  @Post('targets')
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Fijar meta y umbrales verde/amarillo con vigencia (historial inmutable)' })
  @ApiStandardError()
  createTarget(@CurrentUser() ctx: AuthContext, @Body() dto: CreateTargetRequestDto) {
    return this.targets.create(dto, actor(ctx))
  }

  @Get('targets')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Historial de metas' })
  @ApiStandardError()
  listTargets(@CurrentUser() ctx: AuthContext, @Query() q: TargetQueryRequestDto) {
    return this.targets.history(q, actor(ctx))
  }

  @Get('targets/effective')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Meta vigente a una fecha (sede antes que hospital)' })
  @ApiStandardError()
  effectiveTarget(@CurrentUser() ctx: AuthContext, @Query() q: EffectiveTargetQueryRequestDto) {
    return this.targets.effective(q, actor(ctx))
  }

  // ── Valores calculados ──
  @Post('snapshots/run')
  @HttpCode(200)
  @RequirePermission(P.RUN)
  @ApiOperation({ summary: 'Calcular los indicadores de un periodo (idempotente: lo ya calculado no se recalcula)' })
  @ApiStandardError()
  run(@CurrentUser() ctx: AuthContext, @Body() dto: RunSnapshotsRequestDto) {
    return this.snapshots.run(dto, actor(ctx))
  }

  @Get('snapshots')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Valores calculados con semáforo (financieros solo con report:financial)' })
  @ApiStandardError()
  listSnapshots(@CurrentUser() ctx: AuthContext, @Query() q: SnapshotQueryRequestDto) {
    return this.snapshots.list(q, actor(ctx))
  }

  @Get('snapshots/export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar valores a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(@CurrentUser() ctx: AuthContext, @Query() q: SnapshotQueryRequestDto, @Res() res: Response): Promise<void> {
    const result = await this.snapshots.exportCsv(q, actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Get('alerts')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Alertas: indicadores cuyo último valor está en rojo' })
  @ApiStandardError()
  alerts(@CurrentUser() ctx: AuthContext, @Query() q: AlertQueryRequestDto) {
    return this.snapshots.alerts(q, actor(ctx))
  }
}
