import { Controller, ForbiddenException, Get, HttpCode, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ADMIN_DASHBOARD_PERMISSIONS as P } from '../constants/admin-dashboard.constants'
import { DashboardScopeQueryDto, IntegrityQueryDto, SecurityQueryDto, UsageQueryDto } from '../dto/request/admin-dashboard-request.dto'
import { DashboardActor } from '../interfaces/admin-dashboard.interface'
import { AdminDashboardService } from '../services/admin-dashboard.service'

/** Dashboard administrativo (solo lectura, auditado). No expone datos clínicos ni dinero. */
@ApiTags('Admin Dashboard')
@ApiBearerAuth('JWT-auth')
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  private actor(ctx: AuthContext): DashboardActor {
    if (!ctx.tenantId) throw new ForbiddenException('Se requiere un hospital activo')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  @Get('overview')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Resumen: usuarios, sesiones, seguridad, integridad de auditoría, pendientes y salud' })
  @ApiStandardError()
  overview(@CurrentUser() ctx: AuthContext, @Query() q: DashboardScopeQueryDto) {
    return this.dashboard.overview(this.actor(ctx), q.facilityId)
  }

  @Get('users')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Usuarios y membresías por estado, rol y sede' })
  @ApiStandardError()
  users(@CurrentUser() ctx: AuthContext, @Query() q: DashboardScopeQueryDto) {
    return this.dashboard.users(this.actor(ctx), q.facilityId)
  }

  @Get('sessions')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Sesiones activas (refresh tokens vigentes) por sede' })
  @ApiStandardError()
  sessions(@CurrentUser() ctx: AuthContext, @Query() q: DashboardScopeQueryDto) {
    return this.dashboard.sessions(this.actor(ctx), q.facilityId)
  }

  @Get('security')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Eventos de seguridad recientes: logins fallidos, bloqueos, reutilización de tokens (alcance de hospital)' })
  @ApiStandardError()
  security(@CurrentUser() ctx: AuthContext, @Query() q: SecurityQueryDto) {
    return this.dashboard.securityEvents(this.actor(ctx), q.facilityId, q.hours)
  }

  @Get('integrity')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Integridad de la cadena de auditoría y de su anclaje externo (alcance de hospital)' })
  @ApiStandardError()
  integrity(@CurrentUser() ctx: AuthContext, @Query() q: IntegrityQueryDto) {
    return this.dashboard.integrity(this.actor(ctx), q.facilityId, q.verifyChain ?? true)
  }

  @Get('pending')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Colas de pendientes de aprobación entre módulos, con conteos y antigüedad' })
  @ApiStandardError()
  pending(@CurrentUser() ctx: AuthContext, @Query() q: DashboardScopeQueryDto) {
    return this.dashboard.pendingQueues(this.actor(ctx), q.facilityId)
  }

  @Get('usage')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Uso por módulo: actividad de la bitácora por módulo y día' })
  @ApiStandardError()
  usage(@CurrentUser() ctx: AuthContext, @Query() q: UsageQueryDto) {
    return this.dashboard.moduleUsage(this.actor(ctx), q.facilityId, q.from, q.to)
  }

  @Get('health')
  @HttpCode(200)
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Salud: base de datos, migraciones aplicadas y RabbitMQ (alcance de hospital)' })
  @ApiStandardError()
  health(@CurrentUser() ctx: AuthContext, @Query() q: DashboardScopeQueryDto) {
    return this.dashboard.platformHealth(this.actor(ctx), q.facilityId)
  }
}
