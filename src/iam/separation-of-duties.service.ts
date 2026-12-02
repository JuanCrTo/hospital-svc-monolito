import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { SEPARATION_OF_DUTIES_RULES, SeparationOfDutiesRule } from './constants/separation-of-duties.constants'
import { TENANT_ADMIN_ROLE } from './constants/system-roles.constants'

const MEMBERSHIP_PERMISSIONS_SQL = `
  SELECT DISTINCT p."code"
  FROM "membership_roles" mr
  JOIN "roles" r ON r."id" = mr."role_id" AND r."status" = 'active'
  JOIN "role_permissions" rp ON rp."role_id" = r."id"
  JOIN "permissions" p ON p."id" = rp."permission_id"
  WHERE mr."membership_id" = $1 AND ($2::uuid IS NULL OR mr."role_id" <> $2::uuid)
`

const ROLES_PERMISSIONS_SQL = `
  SELECT DISTINCT p."code"
  FROM "role_permissions" rp
  JOIN "permissions" p ON p."id" = rp."permission_id"
  WHERE rp."role_id" = ANY($1::uuid[])
`

const IS_TENANT_ADMIN_SQL = `
  SELECT EXISTS (
    SELECT 1 FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id"
    WHERE mr."membership_id" = $1 AND r."code" = $2
  ) AS is_admin
`

/** Hace cumplir la separación de funciones al definir roles y al asignarlos a personas. */
@Injectable()
export class SeparationOfDutiesService {
  constructor(private readonly dataSource: DataSource) {}

  findViolations(permissionCodes: Iterable<string>): SeparationOfDutiesRule[] {
    const codes = new Set(permissionCodes)
    return SEPARATION_OF_DUTIES_RULES.filter(rule => rule.permissions.every(code => codes.has(code)))
  }

  /** Un rol por sí solo no puede reunir permisos incompatibles. */
  assertRolePermissions(permissionCodes: string[]): void {
    const violations = this.findViolations(permissionCodes)
    if (violations.length > 0) throw new BadRequestException(this.message('The role combines incompatible permissions', violations))
  }

  /** Al asignar roles: la suma de roles del usuario no puede violar la separación de funciones. */
  async assertMembershipCanReceiveRoles(membershipId: string | null, roleIds: string[]): Promise<void> {
    if (roleIds.length === 0) return
    if (membershipId && (await this.isTenantAdmin(membershipId))) return

    const added = await this.rolePermissions(roleIds)
    const current = membershipId ? await this.membershipPermissions(membershipId) : []
    const violations = this.findViolations([...current, ...added])
    if (violations.length > 0) throw new ConflictException(this.message('This assignment breaks separation of duties', violations))
  }

  /** Al cambiar los permisos de un rol: ninguna persona que ya lo tenga puede quedar en conflicto. */
  async assertRoleUpdate(roleId: string, newPermissionCodes: string[]): Promise<void> {
    this.assertRolePermissions(newPermissionCodes)
    const holders: Array<{ membership_id: string }> = await this.dataSource.query(
      'SELECT DISTINCT "membership_id" FROM "membership_roles" WHERE "role_id" = $1',
      [roleId]
    )
    for (const { membership_id } of holders) {
      if (await this.isTenantAdmin(membership_id)) continue
      const others = await this.membershipPermissions(membership_id, roleId)
      const violations = this.findViolations([...others, ...newPermissionCodes])
      if (violations.length > 0) {
        throw new ConflictException(this.message('Users holding this role would break separation of duties', violations))
      }
    }
  }

  private async membershipPermissions(membershipId: string, excludeRoleId: string | null = null): Promise<string[]> {
    const rows: Array<{ code: string }> = await this.dataSource.query(MEMBERSHIP_PERMISSIONS_SQL, [membershipId, excludeRoleId])
    return rows.map(row => row.code)
  }

  private async rolePermissions(roleIds: string[]): Promise<string[]> {
    const rows: Array<{ code: string }> = await this.dataSource.query(ROLES_PERMISSIONS_SQL, [roleIds])
    return rows.map(row => row.code)
  }

  private async isTenantAdmin(membershipId: string): Promise<boolean> {
    const [row] = await this.dataSource.query(IS_TENANT_ADMIN_SQL, [membershipId, TENANT_ADMIN_ROLE.code])
    return row?.is_admin === true
  }

  private message(prefix: string, violations: SeparationOfDutiesRule[]): string {
    return `${prefix}: ${violations.map(rule => `${rule.permissions.join(' + ')} (${rule.reason})`).join('; ')}`
  }
}
