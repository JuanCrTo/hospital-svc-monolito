import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { SecurityEventQueryRequestDto } from '../dto/request/security-event-query-request.dto'
import { SecurityEventResponseDto } from '../dto/response/security-event-response.dto'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AUDIT_EXPORT_PERMISSION, AUDIT_READ_PERMISSION } from '../constants/audit-trail.constants'
import { AuditLogQueryRequestDto, AuditPageRequestDto, AuditRangeRequestDto } from '../dto/request/audit-log-query-request.dto'
import { AuditLogPageResponseDto, AuditLogResponseDto } from '../dto/response/audit-log-response.dto'
import { AuditIntegrityResponseDto, AuditStatsResponseDto } from '../dto/response/audit-stats-response.dto'
import { AuditTrailService } from '../services/audit-trail.service'

/** Auditoría del tenant: consulta, trazas, estadísticas, exportación e integridad. */
@ApiTags('Audit')
@ApiBearerAuth('JWT-auth')
@Controller('audit')
export class AuditTrailController {
  constructor(private readonly auditTrailService: AuditTrailService) {}

  @Get('logs')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Consultar la bitácora de auditoría (cursor, orden descendente)' })
  @ApiStandardResponse(AuditLogPageResponseDto, 200)
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query() query: AuditLogQueryRequestDto): Promise<AuditLogPageResponseDto> {
    const filter = this.auditTrailService.buildFilter(query, this.auditTrailService.requireTenant(ctx.tenantId))
    return this.auditTrailService.list(filter, query.cursor, query.limit)
  }

  @Get('logs/export')
  @RequirePermission(AUDIT_READ_PERMISSION, AUDIT_EXPORT_PERMISSION)
  @ApiOperation({ summary: 'Exportar la bitácora filtrada a CSV (máx. 50.000 filas)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async export(@CurrentUser() ctx: AuthContext, @Query() query: AuditLogQueryRequestDto, @Res() res: Response): Promise<void> {
    const filter = this.auditTrailService.buildFilter(query, this.auditTrailService.requireTenant(ctx.tenantId))
    const result = await this.auditTrailService.exportCsv(filter, ctx.userId)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="audit-logs-${stamp}.csv"`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.setHeader('X-Export-Truncated', String(result.truncated))
    res.status(200).send(result.csv)
  }

  @Get('logs/:id')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Detalle de un evento de auditoría' })
  @ApiStandardResponse(AuditLogResponseDto, 200)
  @ApiStandardError()
  findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AuditLogResponseDto> {
    return this.auditTrailService.findById(id, this.auditTrailService.requireTenant(ctx.tenantId))
  }

  @Get('resources/:resourceType/:resourceId')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Historial de auditoría de un recurso' })
  @ApiStandardResponse(AuditLogPageResponseDto, 200)
  @ApiStandardError()
  resourceTrail(
    @CurrentUser() ctx: AuthContext,
    @Param('resourceType') resourceType: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Query() query: AuditPageRequestDto
  ): Promise<AuditLogPageResponseDto> {
    const tenantId = this.auditTrailService.requireTenant(ctx.tenantId)
    const filter = this.auditTrailService.pageFilter(query, tenantId, { resourceTypes: [resourceType.slice(0, 100)], resourceId })
    return this.auditTrailService.list(filter, query.cursor, query.limit)
  }

  @Get('actors/:userId')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Actividad de un usuario' })
  @ApiStandardResponse(AuditLogPageResponseDto, 200)
  @ApiStandardError()
  actorTrail(
    @CurrentUser() ctx: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: AuditPageRequestDto
  ): Promise<AuditLogPageResponseDto> {
    const filter = this.auditTrailService.pageFilter(query, this.auditTrailService.requireTenant(ctx.tenantId), { actorUserId: userId })
    return this.auditTrailService.list(filter, query.cursor, query.limit)
  }

  @Get('patients/:patientId/access')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Accesos a datos clínicos de un paciente (resource_id o after_summary.patientId)' })
  @ApiStandardResponse(AuditLogPageResponseDto, 200)
  @ApiStandardError()
  patientAccess(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: AuditPageRequestDto
  ): Promise<AuditLogPageResponseDto> {
    const filter = this.auditTrailService.pageFilter(query, this.auditTrailService.requireTenant(ctx.tenantId), { patientId })
    return this.auditTrailService.list(filter, query.cursor, query.limit)
  }

  @Get('stats')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Estadísticas de auditoría del periodo' })
  @ApiStandardResponse(AuditStatsResponseDto, 200)
  @ApiStandardError()
  stats(@CurrentUser() ctx: AuthContext, @Query() query: AuditRangeRequestDto): Promise<AuditStatsResponseDto> {
    return this.auditTrailService.stats(query, this.auditTrailService.requireTenant(ctx.tenantId))
  }

  @Get('integrity')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Verificar inmutabilidad (trigger append-only) y rango de registros' })
  @ApiStandardResponse(AuditIntegrityResponseDto, 200)
  @ApiStandardError()
  integrity(@CurrentUser() ctx: AuthContext): Promise<AuditIntegrityResponseDto> {
    return this.auditTrailService.integrity(this.auditTrailService.requireTenant(ctx.tenantId))
  }

  @Get('security-events')
  @HttpCode(200)
  @RequirePermission(AUDIT_READ_PERMISSION)
  @ApiOperation({ summary: 'Eventos de autenticación y sesión dentro de este hospital (logins, cambios de contexto...)' })
  @ApiStandardResponse(SecurityEventResponseDto, 200)
  @ApiStandardError()
  securityEvents(@CurrentUser() ctx: AuthContext, @Query() query: SecurityEventQueryRequestDto): Promise<SecurityEventResponseDto[]> {
    return this.auditTrailService.listSecurityEvents(query, this.auditTrailService.requireTenant(ctx.tenantId))
  }
}
