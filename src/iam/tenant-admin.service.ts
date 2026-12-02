import { Injectable, NotFoundException } from '@nestjs/common'
import { randomBytes } from 'crypto'
import { hashPassword } from 'src/utils/utils'
import { DataSource, EntityManager, In, Not } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Tenant } from 'src/tenant/model/tenant.entity'
import { UserEntity } from 'src/user/model/user.entity'
import { NON_ADMIN_PERMISSIONS, TENANT_ADMIN_ROLE } from './constants/system-roles.constants'
import { TenantAdminResponseDto } from './dto/response/tenant-admin-response.dto'
import { Membership } from './model/membership.entity'
import { MembershipRole } from './model/membership-role.entity'
import { Permission } from './model/permission.entity'
import { RolePermission } from './model/role-permission.entity'
import { Role } from './model/role.entity'

export type TenantAdminGrant = Omit<TenantAdminResponseDto, 'invitationSent' | 'invitationExpiresAt' | 'invitationId'> & {
  userCreated: boolean
  pendingActivation: boolean
}

/**
 * Bootstrap de la administración de un hospital: garantiza el rol de sistema `tenant_admin`
 * con todos los permisos vigentes (incluidos los que agreguen futuras migraciones) y lo asigna.
 */
@Injectable()
export class TenantAdminService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  /** Crea el rol si no existe y lo sincroniza con todos los permisos administrativos actuales. */
  async ensureRole(manager: EntityManager, tenantId: string): Promise<{ role: Role; permissionCount: number }> {
    const roles = manager.getRepository(Role)
    let role = await roles.findOne({ where: { tenantId, code: TENANT_ADMIN_ROLE.code } })
    if (!role) {
      role = await roles.save(
        roles.create({
          tenantId,
          code: TENANT_ADMIN_ROLE.code,
          name: TENANT_ADMIN_ROLE.name,
          description: TENANT_ADMIN_ROLE.description,
          status: 'active'
        })
      )
    } else if (role.status !== 'active') {
      role.status = 'active'
      await roles.save(role)
    }

    const permissions = await manager.getRepository(Permission).find({ where: { code: Not(In(NON_ADMIN_PERMISSIONS)) } })
    const linked = new Set((await manager.getRepository(RolePermission).find({ where: { roleId: role.id } })).map(row => row.permissionId))
    const missing = permissions.filter(permission => !linked.has(permission.id))
    if (missing.length > 0) {
      await manager.getRepository(RolePermission).insert(missing.map(permission => ({ roleId: role.id, permissionId: permission.id })))
      await manager
        .createQueryBuilder()
        .update(Membership)
        .set({ permissionsVersion: () => 'permissions_version + 1' })
        .where('id IN (SELECT membership_id FROM membership_roles WHERE role_id = :roleId)', { roleId: role.id })
        .execute()
    }
    return { role, permissionCount: permissions.length }
  }

  /**
   * Operación de plataforma: convierte a un usuario en administrador del hospital. Si el correo no tiene cuenta, la
   * crea inactiva (contraseña aleatoria) y `pendingActivation` indica que hay que enviarle una invitación.
   */
  async grant(tenantId: string, email: string, manager?: EntityManager): Promise<TenantAdminGrant> {
    const run = async (em: EntityManager): Promise<TenantAdminGrant> => {
      const tenant = await em.getRepository(Tenant).findOne({ where: { id: tenantId } })
      if (!tenant) throw new NotFoundException('Tenant not found')
      const users = em.getRepository(UserEntity)
      let user = await users.findOne({ where: { email: email.trim() } })
      const userCreated = !user
      if (!user) {
        user = await users.save(
          users.create({
            email: email.trim(),
            passwordHash: await hashPassword(randomBytes(32).toString('hex')),
            role: 'doctor',
            status: 'inactive',
            isPlatformAdmin: false
          })
        )
      }

      const { role, permissionCount } = await this.ensureRole(em, tenantId)

      const memberships = em.getRepository(Membership)
      let membership = await memberships.findOne({ where: { userId: user.id, tenantId } })
      if (!membership) membership = await memberships.save(memberships.create({ userId: user.id, tenantId, status: 'active' }))
      else if (membership.status !== 'active') membership.status = 'active'

      const membershipRoles = em.getRepository(MembershipRole)
      const assigned = await membershipRoles
        .createQueryBuilder('mr')
        .where('mr.membership_id = :membershipId', { membershipId: membership.id })
        .andWhere('mr.role_id = :roleId', { roleId: role.id })
        .andWhere('mr.facility_id IS NULL')
        .getExists()
      if (!assigned) await membershipRoles.insert({ membershipId: membership.id, roleId: role.id, facilityId: null })

      membership.permissionsVersion += 1
      await memberships.save(membership)
      return {
        tenantId,
        userId: user.id,
        membershipId: membership.id,
        roleId: role.id,
        permissionCount,
        userCreated,
        // Locked no se reactiva por invitación (acceptInvitation la rechaza).
        pendingActivation: user.status === 'inactive'
      }
    }

    return this.auditService.audited(
      run,
      result => ({
        action: 'UPDATE',
        resourceType: 'membership',
        resourceId: result.membershipId,
        tenantId,
        afterSummary: { tenantAdminGranted: true, userId: result.userId, roleId: result.roleId, userCreated: result.userCreated }
      }),
      manager
    )
  }
}
