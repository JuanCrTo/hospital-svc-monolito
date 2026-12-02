import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common'
import { DataSource, EntityManager, In } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { AuthContext } from '../interfaces/auth-context.interface'
import { IamPrivilegeService } from '../iam-privilege.service'
import { SeparationOfDutiesService } from '../separation-of-duties.service'
import { Membership } from '../model/membership.entity'
import { Permission } from '../model/permission.entity'
import { RolePermission } from '../model/role-permission.entity'
import { Role } from '../model/role.entity'
import { ROLE_TEMPLATES, RoleTemplate } from './role-templates.constants'
import { ApplyRoleTemplatesRequestDto } from './dto/apply-role-templates-request.dto'
import { ApplyRoleTemplatesResponseDto, RoleTemplateResponseDto } from './dto/role-template-response.dto'

/** Instala en un hospital los roles estándar por cargo (médico, enfermería, facturación, SIAU...). */
@Injectable()
export class RoleTemplateService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly privilegeService: IamPrivilegeService,
    private readonly sodService: SeparationOfDutiesService,
    private readonly auditService: AuditService
  ) {}

  async list(tenantId: string): Promise<RoleTemplateResponseDto[]> {
    const installed = await this.installedRoles(this.dataSource.manager, tenantId)
    return ROLE_TEMPLATES.map(template => {
      const current = installed.get(template.code)
      return {
        code: template.code,
        name: template.name,
        description: template.description,
        scope: template.scope,
        positions: template.positions,
        permissions: [...template.permissions].sort(),
        installed: current !== undefined,
        inSync: current !== undefined && this.sameSet(current, template.permissions)
      }
    })
  }

  /**
   * @param ctx contexto del usuario que aplica (se valida anti-escalada); `null` para la plataforma
   *            al crear el hospital.
   */
  async apply(ctx: AuthContext | null, tenantId: string, dto: ApplyRoleTemplatesRequestDto = {}): Promise<ApplyRoleTemplatesResponseDto> {
    const templates = this.select(dto.codes)
    for (const template of templates) this.sodService.assertRolePermissions(template.permissions)
    if (ctx)
      await this.privilegeService.assertCanGrantPermissions(
        ctx,
        templates.flatMap(t => t.permissions)
      )

    const result: ApplyRoleTemplatesResponseDto = { created: [], updated: [], skipped: [] }

    await this.dataSource.transaction(async manager => {
      const permissions = await this.permissionsByCode(manager, templates)
      const roles = manager.getRepository(Role)

      for (const template of templates) {
        const permissionIds = template.permissions.map(code => permissions.get(code))
        const existing = await roles.findOne({ where: { tenantId, code: template.code } })

        if (!existing) {
          const role = await roles.save(
            roles.create({ tenantId, code: template.code, name: template.name, description: template.description, status: 'active' })
          )
          await manager.getRepository(RolePermission).insert(permissionIds.map(permissionId => ({ roleId: role.id, permissionId })))
          result.created.push(template.code)
          continue
        }

        if (!dto.syncPermissions) {
          result.skipped.push(template.code)
          continue
        }

        await this.sodService.assertRoleUpdate(existing.id, template.permissions)
        await manager.getRepository(RolePermission).delete({ roleId: existing.id })
        await manager.getRepository(RolePermission).insert(permissionIds.map(permissionId => ({ roleId: existing.id, permissionId })))
        await manager
          .createQueryBuilder()
          .update(Membership)
          .set({ permissionsVersion: () => 'permissions_version + 1' })
          .where('id IN (SELECT membership_id FROM membership_roles WHERE role_id = :roleId)', { roleId: existing.id })
          .execute()
        result.updated.push(template.code)
      }

      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'role_template',
          tenantId,
          afterSummary: { ...result, syncPermissions: dto.syncPermissions === true }
        },
        manager
      )
    })
    return result
  }

  private select(codes?: string[]): RoleTemplate[] {
    if (!codes || codes.length === 0) return ROLE_TEMPLATES
    const unknown = codes.filter(code => !ROLE_TEMPLATES.some(template => template.code === code))
    if (unknown.length > 0) throw new BadRequestException(`Unknown role templates: ${unknown.join(', ')}`)
    return ROLE_TEMPLATES.filter(template => codes.includes(template.code))
  }

  private async permissionsByCode(manager: EntityManager, templates: RoleTemplate[]): Promise<Map<string, string>> {
    const codes = [...new Set(templates.flatMap(template => template.permissions))]
    const rows = await manager.getRepository(Permission).find({ where: { code: In(codes) } })
    const missing = codes.filter(code => !rows.some(row => row.code === code))
    if (missing.length > 0) throw new InternalServerErrorException(`Role templates reference unseeded permissions: ${missing.join(', ')}`)
    return new Map(rows.map(row => [row.code, row.id]))
  }

  private async installedRoles(manager: EntityManager, tenantId: string): Promise<Map<string, string[]>> {
    const rows: Array<{ code: string; permission: string | null }> = await manager.query(
      `SELECT r."code", p."code" AS permission
       FROM "roles" r
       LEFT JOIN "role_permissions" rp ON rp."role_id" = r."id"
       LEFT JOIN "permissions" p ON p."id" = rp."permission_id"
       WHERE r."tenant_id" = $1 AND r."code" = ANY($2::varchar[])`,
      [tenantId, ROLE_TEMPLATES.map(template => template.code)]
    )
    const map = new Map<string, string[]>()
    for (const row of rows) {
      const list = map.get(row.code) ?? []
      if (row.permission) list.push(row.permission)
      map.set(row.code, list)
    }
    return map
  }

  private sameSet(a: string[], b: string[]): boolean {
    return a.length === b.length && b.every(code => a.includes(code))
  }
}
