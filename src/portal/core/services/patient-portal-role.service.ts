import { Injectable, InternalServerErrorException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { Role } from 'src/iam/model/role.entity'
import { Permission } from 'src/iam/model/permission.entity'
import { RolePermission } from 'src/iam/model/role-permission.entity'
import { MembershipRole } from 'src/iam/model/membership-role.entity'
import { PATIENT_PORTAL_ROLE, PORTAL_PERMISSION } from '../constants/portal.constants'

/** Garantiza que exista el rol `patient_portal` en el tenant y lo asigna a membresías. */
@Injectable()
export class PatientPortalRoleService {
  async ensureRole(manager: EntityManager, tenantId: string): Promise<Role> {
    const roles = manager.getRepository(Role)
    let role = await roles.findOne({ where: { tenantId, code: PATIENT_PORTAL_ROLE.code } })

    if (!role) {
      role = await roles.save(
        roles.create({
          tenantId,
          code: PATIENT_PORTAL_ROLE.code,
          name: PATIENT_PORTAL_ROLE.name,
          description: PATIENT_PORTAL_ROLE.description,
          status: 'active'
        })
      )
    }

    const permission = await manager.getRepository(Permission).findOne({ where: { code: PORTAL_PERMISSION } })
    if (!permission) throw new InternalServerErrorException(`Permission ${PORTAL_PERMISSION} is not seeded; run migrations`)

    const rolePermissions = manager.getRepository(RolePermission)
    const linked = await rolePermissions.exists({ where: { roleId: role.id, permissionId: permission.id } })
    if (!linked) await rolePermissions.insert({ roleId: role.id, permissionId: permission.id })

    return role
  }

  async assignToMembership(manager: EntityManager, tenantId: string, membershipId: string): Promise<void> {
    const role = await this.ensureRole(manager, tenantId)
    const membershipRoles = manager.getRepository(MembershipRole)
    const assigned = await membershipRoles
      .createQueryBuilder('mr')
      .where('mr.membership_id = :membershipId', { membershipId })
      .andWhere('mr.role_id = :roleId', { roleId: role.id })
      .andWhere('mr.facility_id IS NULL')
      .getExists()
    if (!assigned) await membershipRoles.insert({ membershipId, roleId: role.id, facilityId: null })
  }
}
