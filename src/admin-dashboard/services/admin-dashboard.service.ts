import { Injectable } from '@nestjs/common'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { AUDIT_RESOURCE, DEFAULT_SECURITY_HOURS } from '../constants/admin-dashboard.constants'
import { DashboardActor, DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { AdminDashboardScopeService } from './admin-dashboard-scope.service'
import { AdminHealthService } from './admin-health.service'
import { AdminPeopleService } from './admin-people.service'
import { AdminPendingService } from './admin-pending.service'
import { AdminSecurityService } from './admin-security.service'
import { AdminUsageService } from './admin-usage.service'

/** Orquesta el dashboard administrativo (solo lectura): valida el alcance, consulta y audita cada lectura. */
@Injectable()
export class AdminDashboardService {
  constructor(
    private readonly scopes: AdminDashboardScopeService,
    private readonly people: AdminPeopleService,
    private readonly security: AdminSecurityService,
    private readonly pending: AdminPendingService,
    private readonly usage: AdminUsageService,
    private readonly health: AdminHealthService,
    private readonly audit: AuditService
  ) {}

  private header(s: DashboardScope): Json {
    return { facilityIds: s.facilityIds, hospitalWide: s.hospitalWide, generatedAt: new Date() }
  }

  private async log(section: string, s: DashboardScope, actor: DashboardActor, extra: Json = {}): Promise<void> {
    await this.audit.record({
      action: 'READ',
      resourceType: AUDIT_RESOURCE,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { section, facilityIds: s.facilityIds, hospitalWide: s.hospitalWide, ...extra }
    })
  }

  async overview(actor: DashboardActor, facilityId?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const [users, sessions, security, integrity, pending, health] = await Promise.all([
      this.people.users(s),
      this.people.sessions(s),
      this.security.security(s, DEFAULT_SECURITY_HOURS),
      this.security.integrity(s, false),
      this.pending.pending(s),
      this.health.health(s)
    ])
    await this.log('overview', s, actor)
    return { ...this.header(s), users, sessions, security, integrity, pending, health }
  }

  async users(actor: DashboardActor, facilityId?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.people.users(s)) }
    await this.log('users', s, actor)
    return data
  }

  async sessions(actor: DashboardActor, facilityId?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.people.sessions(s)) }
    await this.log('sessions', s, actor)
    return data
  }

  async securityEvents(actor: DashboardActor, facilityId?: string, hours?: number): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.security.security(s, hours)) }
    await this.log('security', s, actor, { hours: hours ?? DEFAULT_SECURITY_HOURS })
    return data
  }

  async integrity(actor: DashboardActor, facilityId?: string, verifyChain = true): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.security.integrity(s, verifyChain)) }
    await this.log('integrity', s, actor, { verifyChain })
    return data
  }

  async pendingQueues(actor: DashboardActor, facilityId?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.pending.pending(s)) }
    await this.log('pending', s, actor)
    return data
  }

  async moduleUsage(actor: DashboardActor, facilityId?: string, from?: string, to?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.usage.usage(s, actor, from, to)) }
    await this.log('usage', s, actor, { from: data.from, to: data.to })
    return data
  }

  async platformHealth(actor: DashboardActor, facilityId?: string): Promise<Json> {
    const s = await this.scopes.resolve(actor, facilityId)
    const data = { ...this.header(s), ...(await this.health.health(s)) }
    await this.log('health', s, actor)
    return data
  }
}
