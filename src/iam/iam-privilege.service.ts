import { ForbiddenException, Injectable } from '@nestjs/common'
import { DataSource, In } from 'typeorm'
import { AuthContext } from './interfaces/auth-context.interface'
import { IamAccessService } from './iam-access.service'
import { RolePermission } from './model/role-permission.entity'

/**
 * Alcance de lo que se otorga:
 * - `facilityId: null` → todo el hospital (definir roles, asignar roles sin sede, crear membresías).
 * - `facilityId: X`    → solo la sede X.
 */
export interface GrantScope {
  facilityId: string | null
}

const TENANT_SCOPE: GrantScope = { facilityId: null }

/**
 * Evita la escalada de privilegios: solo se pueden otorgar permisos que el actor posee
 * EN EL MISMO ALCANCE. Un permiso que el actor tiene únicamente en una sede no lo habilita
 * para otorgarlo a nivel de todo el hospital ni en otra sede.
 */
@Injectable()
export class IamPrivilegeService {
  constructor(
    private readonly accessService: IamAccessService,
    private readonly dataSource: DataSource
  ) {}

  async assertCanGrantPermissions(ctx: AuthContext, permissionCodes: string[], scope: GrantScope = TENANT_SCOPE): Promise<void> {
    if (ctx.isPlatformAdmin || permissionCodes.length === 0) return
    const held = await this.heldPermissions(ctx, scope)

    const missing = [...new Set(permissionCodes)].filter(code => !held.has(code))
    if (missing.length > 0) {
      const where = scope.facilityId ? 'in that facility' : 'at hospital level'
      throw new ForbiddenException(`You cannot grant permissions you do not hold ${where}: ${missing.sort().join(', ')}`)
    }
  }

  async assertCanGrantRoles(ctx: AuthContext, roleIds: string[], scope: GrantScope = TENANT_SCOPE): Promise<void> {
    if (ctx.isPlatformAdmin || roleIds.length === 0) return
    const rows = await this.dataSource
      .getRepository(RolePermission)
      .find({ where: { roleId: In([...new Set(roleIds)]) }, relations: { permission: true } })
    await this.assertCanGrantPermissions(
      ctx,
      rows.map(row => row.permission.code),
      scope
    )
  }

  /** Permisos que el actor tiene en el alcance pedido. */
  private async heldPermissions(ctx: AuthContext, scope: GrantScope): Promise<Set<string>> {
    if (!ctx.tenantId) throw new ForbiddenException('Active tenant context is required')

    if (scope.facilityId === null) {
      const resolved = await this.accessService.resolve(ctx.userId, ctx.tenantId, ctx.facilityId ?? null)
      if (!resolved) throw new ForbiddenException('No active membership for this context')
      return new Set(resolved.grants.filter(grant => grant.facilityId === null).map(grant => grant.permission))
    }

    // Para otorgar en una sede, el actor debe estar asignado a ella (resolve lo exige).
    const resolved = await this.accessService.resolve(ctx.userId, ctx.tenantId, scope.facilityId)
    if (!resolved) throw new ForbiddenException('You are not assigned to that facility')
    return resolved.permissions
  }
}
