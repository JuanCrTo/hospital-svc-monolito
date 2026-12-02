import { Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { PlatformAuditLogQueryRequestDto } from '../dto/request/audit-log-query-request.dto'
import { PlatformIntegrityQueryRequestDto, PlatformSecurityEventQueryRequestDto } from '../dto/request/security-event-query-request.dto'
import { ChainIntegrityResponseDto, SecurityEventResponseDto } from '../dto/response/security-event-response.dto'
import { AuditLogPageResponseDto } from '../dto/response/audit-log-response.dto'
import { AuditPlatformAdminGuard } from '../guards/audit-platform-admin.guard'
import { AuditTrailService } from '../services/audit-trail.service'
import { AuditAnchorService } from '../services/audit-anchor.service'
import { AuditAnchorResponseDto, AuditAnchorRunResponseDto, AuditAnchorVerifyResponseDto } from '../dto/response/audit-anchor-response.dto'

/** Auditoría transversal para el administrador de plataforma. */
@ApiTags('Platform Audit')
@ApiBearerAuth('JWT-auth')
@AuthenticatedOnly()
@UseGuards(AuditPlatformAdminGuard)
@Controller('platform/audit')
export class PlatformAuditTrailController {
  constructor(
    private readonly auditTrailService: AuditTrailService,
    private readonly auditAnchorService: AuditAnchorService
  ) {}

  @Get('logs')
  @HttpCode(200)
  @ApiOperation({ summary: 'Consultar la bitácora de todos los tenants (filtro opcional tenantId)' })
  @ApiStandardResponse(AuditLogPageResponseDto, 200)
  @ApiStandardError()
  list(@Query() query: PlatformAuditLogQueryRequestDto): Promise<AuditLogPageResponseDto> {
    const filter = this.auditTrailService.buildFilter(query, query.tenantId ?? null, true)
    return this.auditTrailService.list(filter, query.cursor, query.limit)
  }

  @Get('security-events')
  @HttpCode(200)
  @ApiOperation({ summary: 'Eventos de autenticación de toda la plataforma (incluye intentos sin hospital)' })
  @ApiStandardResponse(SecurityEventResponseDto, 200)
  @ApiStandardError()
  securityEvents(@Query() query: PlatformSecurityEventQueryRequestDto): Promise<SecurityEventResponseDto[]> {
    return this.auditTrailService.listSecurityEvents(query, query.tenantId ?? null)
  }

  @Get('integrity')
  @HttpCode(200)
  @ApiOperation({ summary: 'Verificar la cadena de hashes de un hospital (tenantId) o de security_events (sin tenantId)' })
  @ApiStandardResponse(ChainIntegrityResponseDto, 200)
  @ApiStandardError()
  integrity(@Query() query: PlatformIntegrityQueryRequestDto): Promise<ChainIntegrityResponseDto> {
    return query.tenantId
      ? this.auditTrailService.verifyChain('audit_logs', query.tenantId)
      : this.auditTrailService.verifyChain('security_events', 'security')
  }

  @Get('anchors')
  @HttpCode(200)
  @ApiOperation({ summary: 'Anclas publicadas de la cadena de hashes (más recientes primero)' })
  @ApiStandardResponse(AuditAnchorResponseDto, 200)
  @ApiStandardError()
  anchors(@Query('limit') limit?: string): Promise<AuditAnchorResponseDto[]> {
    return this.auditAnchorService.list(limit ? Number(limit) || undefined : undefined)
  }

  @Get('anchors/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Comparar las anclas con la cadena actual: detecta registros recientes borrados o reescritos' })
  @ApiStandardResponse(AuditAnchorVerifyResponseDto, 200)
  @ApiStandardError()
  verifyAnchors(): Promise<AuditAnchorVerifyResponseDto> {
    return this.auditAnchorService.verify()
  }

  @Post('anchors')
  @HttpCode(200)
  @ApiOperation({ summary: 'Anclar ahora las cabezas de las cadenas (además del anclaje programado)' })
  @ApiStandardResponse(AuditAnchorRunResponseDto, 200)
  @ApiStandardError()
  anchorNow(): Promise<AuditAnchorRunResponseDto> {
    return this.auditAnchorService.anchorNow()
  }
}
