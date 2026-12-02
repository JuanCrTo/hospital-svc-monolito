import { Controller, ForbiddenException, Get, HttpCode, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { REPORT_PERMISSIONS as P } from '../constants/report.constants'
import { CompareQueryRequestDto, ExportQueryRequestDto, LogisticsQueryRequestDto, ReportQueryRequestDto } from '../dto/request/report-request.dto'
import { ReportActor } from '../interfaces/report.interface'
import { ReportService } from '../services/report.service'

/** Reportes gerenciales (solo lectura, auditados). La sede por defecto es la activa del token. */
@ApiTags('Reports')
@ApiBearerAuth('JWT-auth')
@Controller('reports')
export class ReportController {
  constructor(private readonly reports: ReportService) {}

  private actor(ctx: AuthContext): ReportActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere un hospital activo')
    if (!ctx.facilityId) throw new ForbiddenException('Se requiere una sede activa')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  @Get('dashboard')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Tablero ejecutivo (las cifras de dinero solo con report:financial)' })
  @ApiStandardError()
  dashboard(@CurrentUser() ctx: AuthContext, @Query() q: ReportQueryRequestDto) {
    return this.reports.dashboard(q, this.actor(ctx))
  }

  @Get('care')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Asistencial: citas, no-show, ocupación de consultorios y camas, TAT de laboratorio' })
  @ApiStandardError()
  care(@CurrentUser() ctx: AuthContext, @Query() q: ReportQueryRequestDto) {
    return this.reports.careReport(q, this.actor(ctx))
  }

  @Get('financial')
  @HttpCode(200)
  @RequirePermission(P.READ, P.FINANCIAL)
  @ApiOperation({ summary: 'Financiero: facturación, recaudo, cartera por edades, glosas, ingresos por EPS y servicio' })
  @ApiStandardError()
  financial(@CurrentUser() ctx: AuthContext, @Query() q: ReportQueryRequestDto) {
    return this.reports.financialReport(q, this.actor(ctx))
  }

  @Get('logistics')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Logístico: valorización (con report:financial), rotación, vencimientos, consumo, equipos, mantenimiento y compras' })
  @ApiStandardError()
  logistics(@CurrentUser() ctx: AuthContext, @Query() q: LogisticsQueryRequestDto) {
    return this.reports.logisticsReport(q, this.actor(ctx))
  }

  @Get('hr')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Talento humano: cobertura de turnos, horas, extras/nocturnas; costo laboral y salarios solo con report:financial' })
  @ApiStandardError()
  hr(@CurrentUser() ctx: AuthContext, @Query() q: ReportQueryRequestDto) {
    return this.reports.hrReport(q, this.actor(ctx))
  }

  @Get('compare')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Comparativo periodo contra periodo (por defecto, contra el periodo anterior de igual duración)' })
  @ApiStandardError()
  compare(@CurrentUser() ctx: AuthContext, @Query() q: CompareQueryRequestDto) {
    return this.reports.compare(q, this.actor(ctx))
  }

  @Get('export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar un reporte a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(@CurrentUser() ctx: AuthContext, @Query() q: ExportQueryRequestDto, @Res() res: Response): Promise<void> {
    const result = await this.reports.exportCsv(q, this.actor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }
}
