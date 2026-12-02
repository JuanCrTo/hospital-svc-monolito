import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createHash, randomBytes } from 'crypto'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { getLogContext } from 'src/common/logging/log-context.storage'
import { EmailService } from 'src/email/email.service'
import { hashPassword } from 'src/utils/utils'
import { Facility } from 'src/facility/model/facility.entity'
import { Tenant } from 'src/tenant/model/tenant.entity'
import { UserEntity } from 'src/user/model/user.entity'
import { UserService } from 'src/user/user.service'
import { AssignFacilityRequestDto } from './dto/request/assign-facility-request.dto'
import { AssignRoleRequestDto } from './dto/request/assign-role-request.dto'
import { CreateDepartmentRequestDto } from './dto/request/create-department-request.dto'
import { CreateFacilityRequestDto } from './dto/request/create-facility-request.dto'
import { CreateInvitationRequestDto } from './dto/request/create-invitation-request.dto'
import { CreateMembershipRequestDto } from './dto/request/create-membership-request.dto'
import { CreateRoleRequestDto } from './dto/request/create-role-request.dto'
import { CreateTenantRequestDto, UpdateTenantRequestDto } from './dto/request/create-tenant-request.dto'
import { UpdateDepartmentRequestDto } from './dto/request/update-department-request.dto'
import { UpdateFacilityRequestDto } from './dto/request/update-facility-request.dto'
import { UpdateMembershipStatusRequestDto } from './dto/request/update-membership-status-request.dto'
import { UpdateRoleRequestDto } from './dto/request/update-role-request.dto'
import { DepartmentResponseDto } from './dto/response/department-response.dto'
import { InvitationEmailStatusDto } from './dto/response/invitation-email-status.dto'
import { TenantAdminResponseDto } from './dto/response/tenant-admin-response.dto'
import { InvitationResponseDto } from './dto/response/invitation-response.dto'
import { ResendInvitationResponseDto } from './dto/response/resend-invitation-response.dto'
import { ResolvedPermissionsResponseDto } from './dto/response/resolved-permissions-response.dto'
import { FacilityResponseDto } from './dto/response/facility-response.dto'
import { MembershipResponseDto } from './dto/response/membership-response.dto'
import { PermissionResponseDto } from './dto/response/permission-response.dto'
import { RoleResponseDto } from './dto/response/role-response.dto'
import { CreateTenantResponseDto } from './dto/response/create-tenant-response.dto'
import { TenantResponseDto } from './dto/response/tenant-response.dto'
import { AuthContext } from './interfaces/auth-context.interface'
import { IamAccessService } from './iam-access.service'
import { IamPrivilegeService } from './iam-privilege.service'
import { TenantAdminService } from './tenant-admin.service'
import { SeparationOfDutiesService } from './separation-of-duties.service'
import { RoleTemplateService } from './role-templates/role-template.service'
import { RESERVED_ROLE_CODES, TENANT_ADMIN_ROLE } from './constants/system-roles.constants'
import { mapDepartmentToDto } from './mapper/department-response.mapper'
import { mapFacilityToDto } from './mapper/facility-response.mapper'
import { mapMembershipToDto } from './mapper/membership-response.mapper'
import { mapPermissionToDto } from './mapper/permission-response.mapper'
import { mapRoleToDto } from './mapper/role-response.mapper'
import { mapTenantToDto } from './mapper/tenant-response.mapper'
import { Department } from './model/department.entity'
import { FacilityAssignment } from './model/facility-assignment.entity'
import { MembershipRole } from './model/membership-role.entity'
import { Membership } from './model/membership.entity'
import { Permission } from './model/permission.entity'
import { RefreshTokenService } from './refresh-token.service'
import { RolePermission } from './model/role-permission.entity'
import { Role } from './model/role.entity'
import { UserInvitation } from './model/user-invitation.entity'

const INVITATION_TTL_MS = 72 * 60 * 60 * 1000
const RESEND_INVITATION_COOLDOWN_MS = 60 * 1000

export interface AvailableContext {
  tenantId: string
  tenantName: string
  facilityId: string | null
  facilityName: string | null
  permissionsVersion: number
}

@Injectable()
export class IamService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepository: Repository<RolePermission>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    @InjectRepository(MembershipRole)
    private readonly membershipRoleRepository: Repository<MembershipRole>,
    @InjectRepository(FacilityAssignment)
    private readonly facilityAssignmentRepository: Repository<FacilityAssignment>,
    @InjectRepository(UserInvitation)
    private readonly invitationRepository: Repository<UserInvitation>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly accessService: IamAccessService,
    private readonly userService: UserService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly privilegeService: IamPrivilegeService,
    private readonly tenantAdminService: TenantAdminService,
    private readonly sodService: SeparationOfDutiesService,
    private readonly roleTemplateService: RoleTemplateService
  ) {}

  async getCurrentTenant(ctx: AuthContext): Promise<Tenant> {
    const tenantId = this.requireTenant(ctx)
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } })
    if (!tenant) throw new NotFoundException('Tenant not found')
    return tenant
  }

  async listTenants(): Promise<TenantResponseDto[]> {
    const tenants = await this.tenantRepository.find({ order: { name: 'ASC' } })
    return tenants.map(mapTenantToDto)
  }

  async getTenantById(id: string): Promise<TenantResponseDto> {
    const tenant = await this.tenantRepository.findOne({ where: { id } })
    if (!tenant) throw new NotFoundException('Tenant not found')
    return mapTenantToDto(tenant)
  }

  async createTenant(dto: CreateTenantRequestDto, actorUserId: string | null = null): Promise<CreateTenantResponseDto> {
    const duplicated = await this.tenantRepository.findOne({ where: { slug: dto.slug } })
    if (duplicated) throw new ConflictException('Tenant slug already exists')

    const tenant = await this.dataSource.transaction(async manager => {
      const saved = await manager.save(
        manager.create(Tenant, {
          name: dto.name,
          slug: dto.slug,
          status: dto.status ?? 'active'
        })
      )
      if (dto.initialFacility) {
        await manager.save(
          manager.create(Facility, {
            tenantId: saved.id,
            name: dto.initialFacility.name,
            code: dto.initialFacility.code,
            timezone: dto.initialFacility.timezone ?? 'America/Bogota',
            status: 'active'
          })
        )
      }
      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'tenant',
          resourceId: saved.id,
          tenantId: saved.id,
          afterSummary: { name: saved.name, slug: saved.slug, status: saved.status }
        },
        manager
      )
      return saved
    })

    if (dto.applyRoleTemplates !== false) await this.roleTemplateService.apply(null, tenant.id)
    const adminGrant = dto.adminEmail ? await this.grantTenantAdmin(tenant.id, dto.adminEmail, actorUserId) : null

    return { ...mapTenantToDto(tenant), adminGrant }
  }

  /**
   * Plataforma: asigna (o resincroniza) el rol `tenant_admin`. Si el correo no tiene cuenta, o la cuenta aún no se
   * activó, se crea pendiente y se envía una invitación para que la persona defina su contraseña.
   */
  async grantTenantAdmin(tenantId: string, email: string, actorUserId: string | null): Promise<TenantAdminResponseDto> {
    const result = await this.tenantAdminService.grant(tenantId, email)
    const { pendingActivation } = result
    const grant = {
      tenantId,
      userId: result.userId,
      membershipId: result.membershipId,
      roleId: result.roleId,
      permissionCount: result.permissionCount
    }
    if (!pendingActivation) {
      return { ...grant, invitationSent: false, invitationExpiresAt: null, invitationId: null }
    }
    const invitation = await this.createInvitation(grant.userId, tenantId, actorUserId)
    await this.sendInvitationLink(email.trim(), invitation.token, invitation.id)
    return { ...grant, invitationSent: true, invitationExpiresAt: invitation.expiresAt, invitationId: invitation.id }
  }

  async updateTenant(id: string, dto: UpdateTenantRequestDto): Promise<TenantResponseDto> {
    const tenant = await this.tenantRepository.findOne({ where: { id } })
    if (!tenant) throw new NotFoundException('Tenant not found')
    const before = { name: tenant.name, status: tenant.status }

    if (dto.name !== undefined) tenant.name = dto.name
    if (dto.status !== undefined) tenant.status = dto.status
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.tenantRepository).save(tenant),
      saved => ({
        action: 'UPDATE',
        resourceType: 'tenant',
        resourceId: saved.id,
        tenantId: saved.id,
        beforeSummary: before,
        afterSummary: { name: saved.name, status: saved.status }
      })
    )

    return mapTenantToDto(saved)
  }

  async listFacilities(ctx: AuthContext): Promise<FacilityResponseDto[]> {
    const tenantId = this.requireTenant(ctx)
    const facilities = await this.facilityRepository.find({ where: { tenantId }, order: { name: 'ASC' } })
    return facilities.map(mapFacilityToDto)
  }

  async getFacility(ctx: AuthContext, id: string): Promise<FacilityResponseDto> {
    const facility = await this.findFacility(ctx, id)
    return mapFacilityToDto(facility)
  }

  async createFacility(ctx: AuthContext, dto: CreateFacilityRequestDto): Promise<FacilityResponseDto> {
    const tenantId = this.requireTenant(ctx)
    const duplicated = await this.facilityRepository.findOne({ where: { tenantId, code: dto.code } })
    if (duplicated) throw new ConflictException('Facility code already exists')

    const facility = this.facilityRepository.create({
      tenantId,
      name: dto.name,
      code: dto.code,
      timezone: dto.timezone ?? 'America/Bogota',
      status: dto.status ?? 'active'
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.facilityRepository).save(facility),
      saved => ({
        action: 'CREATE',
        resourceType: 'facility',
        resourceId: saved.id,
        afterSummary: { name: saved.name, code: saved.code, status: saved.status }
      })
    )

    return mapFacilityToDto(saved)
  }

  async updateFacility(ctx: AuthContext, id: string, dto: UpdateFacilityRequestDto): Promise<FacilityResponseDto> {
    const facility = await this.findFacility(ctx, id)
    const before = { name: facility.name, code: facility.code, status: facility.status }

    if (dto.code && dto.code !== facility.code) {
      const duplicated = await this.facilityRepository.findOne({
        where: { tenantId: facility.tenantId, code: dto.code }
      })
      if (duplicated) throw new ConflictException('Facility code already exists')
      facility.code = dto.code
    }
    if (dto.name !== undefined) facility.name = dto.name
    if (dto.timezone !== undefined) facility.timezone = dto.timezone
    if (dto.status !== undefined) facility.status = dto.status

    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.facilityRepository).save(facility),
      saved => ({
        action: 'UPDATE',
        resourceType: 'facility',
        resourceId: saved.id,
        beforeSummary: before,
        afterSummary: { name: saved.name, code: saved.code, status: saved.status }
      })
    )

    return mapFacilityToDto(saved)
  }

  async listDepartments(ctx: AuthContext, facilityId?: string): Promise<DepartmentResponseDto[]> {
    const tenantId = this.requireTenant(ctx)
    const where: Record<string, unknown> = { tenantId }
    if (facilityId) where.facilityId = facilityId
    const departments = await this.departmentRepository.find({ where, order: { name: 'ASC' } })
    return departments.map(mapDepartmentToDto)
  }

  async getDepartment(ctx: AuthContext, id: string): Promise<DepartmentResponseDto> {
    const department = await this.findDepartment(ctx, id)
    return mapDepartmentToDto(department)
  }

  async createDepartment(ctx: AuthContext, dto: CreateDepartmentRequestDto): Promise<DepartmentResponseDto> {
    const tenantId = this.requireTenant(ctx)
    await this.findFacility(ctx, dto.facilityId)

    const duplicated = await this.departmentRepository.findOne({
      where: { tenantId, facilityId: dto.facilityId, code: dto.code }
    })
    if (duplicated) throw new ConflictException('Department code already exists in this facility')

    const department = this.departmentRepository.create({
      tenantId,
      facilityId: dto.facilityId,
      name: dto.name,
      code: dto.code
    })
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.departmentRepository).save(department),
      saved => ({
        action: 'CREATE',
        resourceType: 'department',
        resourceId: saved.id,
        afterSummary: { name: saved.name, code: saved.code, facilityId: saved.facilityId }
      })
    )

    return mapDepartmentToDto(saved)
  }

  async updateDepartment(ctx: AuthContext, id: string, dto: UpdateDepartmentRequestDto): Promise<DepartmentResponseDto> {
    const department = await this.findDepartment(ctx, id)
    const before = { name: department.name, code: department.code, status: department.status }

    if (dto.code && dto.code !== department.code) {
      const duplicated = await this.departmentRepository.findOne({
        where: { tenantId: department.tenantId, facilityId: department.facilityId, code: dto.code }
      })
      if (duplicated) throw new ConflictException('Department code already exists in this facility')
      department.code = dto.code
    }
    if (dto.name !== undefined) department.name = dto.name
    if (dto.status !== undefined) department.status = dto.status

    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.departmentRepository).save(department),
      saved => ({
        action: 'UPDATE',
        resourceType: 'department',
        resourceId: saved.id,
        beforeSummary: before,
        afterSummary: { name: saved.name, code: saved.code, status: saved.status }
      })
    )

    return mapDepartmentToDto(saved)
  }

  async listPermissions(): Promise<PermissionResponseDto[]> {
    const permissions = await this.permissionRepository.find({ order: { code: 'ASC' } })
    return permissions.map(mapPermissionToDto)
  }

  async listRoles(ctx: AuthContext): Promise<RoleResponseDto[]> {
    const tenantId = this.requireTenant(ctx)
    const roles = await this.roleRepository.find({ where: { tenantId }, order: { name: 'ASC' } })
    return Promise.all(roles.map(role => this.roleWithPermissions(role)))
  }

  async getRole(ctx: AuthContext, id: string): Promise<RoleResponseDto> {
    const role = await this.findRole(ctx, id)
    return this.roleWithPermissions(role)
  }

  async createRole(ctx: AuthContext, dto: CreateRoleRequestDto): Promise<RoleResponseDto> {
    const tenantId = this.requireTenant(ctx)
    if (RESERVED_ROLE_CODES.includes(dto.code)) throw new BadRequestException(`Role code ${dto.code} is reserved by the system`)
    const duplicated = await this.roleRepository.findOne({ where: { tenantId, code: dto.code } })
    if (duplicated) throw new ConflictException('Role code already exists')

    const permissions = await this.resolvePermissions(dto.permissions)
    this.sodService.assertRolePermissions(dto.permissions ?? [])
    await this.privilegeService.assertCanGrantPermissions(ctx, dto.permissions ?? [])

    const role = await this.dataSource.transaction(async manager => {
      const saved = await manager.save(
        manager.create(Role, {
          tenantId,
          name: dto.name,
          code: dto.code,
          description: dto.description ?? null
        })
      )
      if (permissions.length > 0) {
        await manager.insert(
          RolePermission,
          permissions.map(permission => ({ roleId: saved.id, permissionId: permission.id }))
        )
      }
      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'role',
          resourceId: saved.id,
          afterSummary: { name: saved.name, code: saved.code, permissions: dto.permissions }
        },
        manager
      )
      return saved
    })

    return this.roleWithPermissions(role)
  }

  async updateRole(ctx: AuthContext, id: string, dto: UpdateRoleRequestDto): Promise<RoleResponseDto> {
    const role = await this.findRole(ctx, id)
    if (RESERVED_ROLE_CODES.includes(role.code)) throw new ForbiddenException('System roles cannot be modified')
    const before = { name: role.name, status: role.status }
    const permissions = dto.permissions ? await this.resolvePermissions(dto.permissions) : null
    if (dto.permissions) {
      await this.privilegeService.assertCanGrantPermissions(ctx, dto.permissions)
      await this.sodService.assertRoleUpdate(role.id, dto.permissions)
    }

    await this.dataSource.transaction(async manager => {
      if (dto.name !== undefined) role.name = dto.name
      if (dto.description !== undefined) role.description = dto.description
      if (dto.status !== undefined) role.status = dto.status
      await manager.save(role)

      if (permissions) {
        await manager.delete(RolePermission, { roleId: role.id })
        if (permissions.length > 0) {
          await manager.insert(
            RolePermission,
            permissions.map(permission => ({ roleId: role.id, permissionId: permission.id }))
          )
        }
      }

      if (permissions || dto.status !== undefined) {
        await this.bumpMembershipsForRole(manager, role.id)
      }

      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'role',
          resourceId: role.id,
          beforeSummary: before,
          afterSummary: { name: role.name, status: role.status, permissions: dto.permissions ?? undefined }
        },
        manager
      )
    })

    return this.roleWithPermissions(role)
  }

  async listMemberships(ctx: AuthContext): Promise<MembershipResponseDto[]> {
    const tenantId = this.requireTenant(ctx)
    const memberships = await this.membershipRepository.find({ where: { tenantId }, order: { createdAt: 'ASC' } })
    return Promise.all(memberships.map(membership => this.membershipResponse(membership)))
  }

  async getMembership(ctx: AuthContext, id: string): Promise<MembershipResponseDto> {
    const membership = await this.findMembership(ctx, id)
    return this.membershipResponse(membership)
  }

  async createMembership(ctx: AuthContext, dto: CreateMembershipRequestDto): Promise<MembershipResponseDto> {
    const tenantId = this.requireTenant(ctx)
    const user = await this.userService.findByEmailRaw(dto.email)
    if (!user) throw new NotFoundException('User not found')

    const existing = await this.membershipRepository.findOne({ where: { userId: user.id, tenantId } })
    if (existing) throw new ConflictException('User already belongs to this tenant')

    const roles = dto.roleIds?.length ? await this.findRolesByIds(tenantId, dto.roleIds) : []
    await this.privilegeService.assertCanGrantRoles(
      ctx,
      roles.map(role => role.id)
    )
    await this.sodService.assertMembershipCanReceiveRoles(
      null,
      roles.map(role => role.id)
    )

    const membership = await this.dataSource.transaction(async manager => {
      const saved = await manager.save(manager.create(Membership, { userId: user.id, tenantId }))
      if (roles.length > 0) {
        await manager.insert(
          MembershipRole,
          roles.map(role => ({ membershipId: saved.id, roleId: role.id, facilityId: null }))
        )
      }
      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'membership',
          resourceId: saved.id,
          afterSummary: { userId: user.id, tenantId, roleIds: roles.map(role => role.id) }
        },
        manager
      )
      return saved
    })

    return this.membershipResponse(membership)
  }

  async inviteMember(ctx: AuthContext, dto: CreateInvitationRequestDto): Promise<InvitationResponseDto> {
    const tenantId = this.requireTenant(ctx)
    const roles = dto.roleIds?.length ? await this.findRolesByIds(tenantId, dto.roleIds) : []
    await this.privilegeService.assertCanGrantRoles(
      ctx,
      roles.map(role => role.id)
    )
    await this.sodService.assertMembershipCanReceiveRoles(
      null,
      roles.map(role => role.id)
    )
    const facilities = dto.facilityIds?.length ? await this.findFacilitiesByIds(tenantId, dto.facilityIds) : []

    const user = await this.userService.findByEmailRaw(dto.email)
    if (user) {
      const existing = await this.membershipRepository.findOne({ where: { userId: user.id, tenantId } })
      if (existing) {
        if (user.status === 'active') throw new ConflictException('User already belongs to this tenant')
        const invitation = await this.createInvitation(user.id, tenantId, ctx.userId)
        await this.sendInvitationLink(user.email, invitation.token, invitation.id)
        return {
          membership: await this.membershipResponse(existing),
          invitationSent: true,
          invitationId: invitation.id,
          expiresAt: invitation.expiresAt
        }
      }
    }

    let rawToken: string | null = null
    let expiresAt: Date | null = null
    let invitationId: string | null = null

    const membership = await this.dataSource.transaction(async manager => {
      let userId = user?.id
      if (!userId) {
        const created = await manager.save(
          manager.create(UserEntity, {
            email: dto.email,
            passwordHash: await hashPassword(randomBytes(32).toString('hex')),
            role: dto.role ?? 'doctor',
            status: 'inactive',
            isPlatformAdmin: false
          })
        )
        userId = created.id
      }

      const saved = await manager.save(manager.create(Membership, { userId, tenantId }))
      if (roles.length > 0) {
        await manager.insert(
          MembershipRole,
          roles.map(role => ({ membershipId: saved.id, roleId: role.id, facilityId: null }))
        )
      }
      if (facilities.length > 0) {
        await manager.insert(
          FacilityAssignment,
          facilities.map(facility => ({ membershipId: saved.id, facilityId: facility.id }))
        )
      }

      if (!user || user.status !== 'active') {
        rawToken = randomBytes(32).toString('base64url')
        expiresAt = new Date(Date.now() + INVITATION_TTL_MS)
        const inserted = await manager.insert(UserInvitation, {
          userId,
          tenantId,
          tokenHash: this.hashToken(rawToken),
          expiresAt,
          createdBy: ctx.userId
        })
        invitationId = inserted.identifiers[0].id as string
      }

      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'membership',
          resourceId: saved.id,
          afterSummary: {
            userId: saved.userId,
            tenantId,
            roleIds: roles.map(role => role.id),
            facilityIds: facilities.map(facility => facility.id),
            invitationSent: rawToken !== null
          }
        },
        manager
      )
      return saved
    })

    if (rawToken && invitationId) {
      await this.sendInvitationLink(dto.email, rawToken, invitationId)
    } else {
      await this.emailService.sendEmailWelcome(membership.userId, membership.tenantId)
    }

    return {
      membership: await this.membershipResponse(membership),
      invitationSent: rawToken !== null,
      invitationId,
      expiresAt
    }
  }

  /**
   * Reenvía la invitación a un miembro cuya cuenta aún no se activa: revoca la vigente, emite otra (72 h) y encola el correo.
   * Límite: 1 reenvío por minuto por miembro (cada reenvío dispara un correo; evita inundar el buzón y gastar cuota del proveedor).
   */
  async resendInvitation(ctx: AuthContext, membershipId: string): Promise<ResendInvitationResponseDto> {
    const membership = await this.findMembership(ctx, membershipId)
    const user = await this.userRepository.findOne({ where: { id: membership.userId } })
    if (!user) throw new NotFoundException('Membership not found')
    if (user.status === 'active') throw new ConflictException('El empleado ya activó su cuenta')
    if (user.status !== 'inactive') throw new ConflictException('La cuenta del empleado está bloqueada')
    if (membership.status !== 'active') throw new ConflictException('La membresía no está activa')

    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)
    const invitationId = await this.dataSource.transaction(async manager => {
      // Bloquea la membresía para que dos reenvíos simultáneos no esquiven el límite.
      await manager.query('SELECT id FROM memberships WHERE id = $1 FOR UPDATE', [membership.id])
      const last = await manager.findOne(UserInvitation, {
        where: { userId: user.id, tenantId: membership.tenantId },
        order: { createdAt: 'DESC' }
      })
      if (last && Date.now() - last.createdAt.getTime() < RESEND_INVITATION_COOLDOWN_MS) {
        throw new HttpException('Espera un minuto antes de reenviar otra invitación', HttpStatus.TOO_MANY_REQUESTS)
      }
      const revoked = await manager.update(
        UserInvitation,
        { userId: user.id, tenantId: membership.tenantId, acceptedAt: IsNull(), revokedAt: IsNull() },
        { revokedAt: new Date() }
      )
      const inserted = await manager.insert(UserInvitation, {
        userId: user.id,
        tenantId: membership.tenantId,
        tokenHash: this.hashToken(token),
        expiresAt,
        createdBy: ctx.userId
      })
      const id = inserted.identifiers[0].id as string
      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'membership',
          resourceId: membership.id,
          afterSummary: { invitationResent: true, invitationId: id, revokedInvitations: revoked.affected ?? 0 }
        },
        manager
      )
      return id
    })

    await this.sendInvitationLink(user.email, token, invitationId)
    return { invitationId, expiresAt }
  }

  /** Estado del correo de una invitación (`pending` en cola, `sent` aceptado por el proveedor, `failed` con su motivo). Solo las del hospital indicado. */
  async getInvitationEmailStatus(id: string, ctx: AuthContext): Promise<InvitationEmailStatusDto> {
    return this.invitationEmailStatus(id, this.requireTenant(ctx))
  }

  /** Plataforma: lo mismo para cualquier hospital. */
  async getTenantInvitationEmailStatus(tenantId: string, id: string): Promise<InvitationEmailStatusDto> {
    return this.invitationEmailStatus(id, tenantId)
  }

  private async invitationEmailStatus(id: string, tenantId: string): Promise<InvitationEmailStatusDto> {
    const invitation = await this.invitationRepository.findOne({ where: { id, tenantId } })
    if (!invitation) throw new NotFoundException('Invitation not found')
    return {
      id: invitation.id,
      emailStatus: invitation.emailStatus,
      emailError: invitation.emailError,
      expiresAt: invitation.expiresAt,
      accepted: invitation.acceptedAt !== null,
      revoked: invitation.revokedAt !== null
    }
  }

  async acceptInvitation(rawToken: string, password: string): Promise<void> {
    const tokenHash = this.hashToken(rawToken)

    const accepted = await this.dataSource.transaction(async manager => {
      const invitation = await manager.findOne(UserInvitation, {
        where: { tokenHash },
        lock: { mode: 'pessimistic_write' }
      })
      if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt.getTime() <= Date.now()) {
        throw new BadRequestException('Invalid or expired invitation')
      }

      const user = await manager.findOne(UserEntity, { where: { id: invitation.userId } })
      if (!user || user.status === 'locked') throw new BadRequestException('Invalid invitation')

      const claimed = await manager.update(
        UserInvitation,
        { id: invitation.id, acceptedAt: IsNull(), revokedAt: IsNull() },
        { acceptedAt: new Date() }
      )
      if (claimed.affected !== 1) throw new BadRequestException('Invalid or expired invitation')

      user.passwordHash = await hashPassword(password)
      if (user.status !== 'active') user.status = 'active'
      await manager.save(user)

      await manager.update(
        UserInvitation,
        { userId: user.id, tenantId: invitation.tenantId, acceptedAt: IsNull(), revokedAt: IsNull() },
        { revokedAt: new Date() }
      )

      // Flujo público: la conexión no tiene hospital; se fija solo para esta transacción (RLS de audit_logs).
      await applyRlsContext(manager, { tenantId: invitation.tenantId, userId: user.id })
      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'user',
          resourceId: user.id,
          tenantId: invitation.tenantId,
          actorUserId: user.id,
          afterSummary: { invitationAccepted: true }
        },
        manager
      )

      return { user, tenantId: invitation.tenantId }
    })

    const logContext = getLogContext()
    if (logContext) {
      logContext.actorUserId = accepted.user.id
      logContext.tenantId = accepted.tenantId
      logContext.facilityId = null
      logContext.isPlatformAdmin = accepted.user.isPlatformAdmin === true
    }
  }

  async getResolvedPermissions(ctx: AuthContext): Promise<ResolvedPermissionsResponseDto> {
    const tenantId = this.requireTenant(ctx)
    const resolved = await this.accessService.resolve(ctx.userId, tenantId, ctx.facilityId)
    if (!resolved) throw new ForbiddenException('No active membership for this context')
    return {
      permissions: Array.from(resolved.permissions).sort(),
      grants: resolved.grants
    }
  }

  async updateMembershipStatus(ctx: AuthContext, id: string, dto: UpdateMembershipStatusRequestDto): Promise<MembershipResponseDto> {
    const membership = await this.findMembership(ctx, id)
    const before = { status: membership.status }
    await this.assertAdminProtection(ctx, membership, { losesAccess: dto.status !== 'active' })

    membership.status = dto.status
    membership.permissionsVersion += 1
    await this.auditService.audited(
      async manager => {
        await manager.withRepository(this.membershipRepository).save(membership)
        if (dto.status !== 'active') {
          await this.refreshTokenService.revokeForUserTenant(membership.userId, membership.tenantId, manager)
        }
      },
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'membership',
        resourceId: membership.id,
        beforeSummary: before,
        afterSummary: { status: membership.status, ...(dto.reason ? { reason: dto.reason } : {}) }
      })
    )

    return this.membershipResponse(membership)
  }

  async assignRole(ctx: AuthContext, membershipId: string, dto: AssignRoleRequestDto): Promise<MembershipResponseDto> {
    const membership = await this.findMembership(ctx, membershipId)
    const role = await this.findRole(ctx, dto.roleId)
    if (role.status !== 'active') throw new BadRequestException('Role is inactive')
    await this.privilegeService.assertCanGrantRoles(ctx, [role.id], { facilityId: dto.facilityId ?? null })
    await this.sodService.assertMembershipCanReceiveRoles(membership.id, [role.id])

    if (dto.facilityId) {
      await this.findFacility(ctx, dto.facilityId)
      const assignment = await this.facilityAssignmentRepository.findOne({
        where: { membershipId: membership.id, facilityId: dto.facilityId, status: 'active' }
      })
      if (!assignment) throw new BadRequestException('Facility must be assigned to the membership first')
    }

    const duplicated = await this.membershipRoleRepository.findOne({
      where: { membershipId: membership.id, roleId: role.id, facilityId: dto.facilityId ?? null }
    })
    if (duplicated) throw new ConflictException('Role already assigned')

    await this.auditService.audited(
      async manager => {
        const saved = await manager.withRepository(this.membershipRoleRepository).save(
          this.membershipRoleRepository.create({
            membershipId: membership.id,
            roleId: role.id,
            facilityId: dto.facilityId ?? null
          })
        )
        await this.bumpMembershipVersion(membership.id, manager)
        return saved
      },
      saved => ({
        action: 'UPDATE',
        resourceType: 'membership',
        resourceId: membership.id,
        afterSummary: { membershipRoleId: saved.id, roleId: role.id, facilityId: saved.facilityId }
      })
    )
    membership.permissionsVersion += 1

    return this.membershipResponse(membership)
  }

  async removeRole(ctx: AuthContext, membershipId: string, membershipRoleId: string): Promise<void> {
    const membership = await this.findMembership(ctx, membershipId)
    const membershipRole = await this.membershipRoleRepository.findOne({
      where: { id: membershipRoleId, membershipId: membership.id }
    })
    if (!membershipRole) throw new NotFoundException('Membership role not found')
    const removedRole = await this.roleRepository.findOne({ where: { id: membershipRole.roleId } })
    await this.assertAdminProtection(ctx, membership, { losesAccess: removedRole?.code === TENANT_ADMIN_ROLE.code })

    await this.auditService.audited(
      async manager => {
        await manager.withRepository(this.membershipRoleRepository).delete(membershipRole.id)
        await this.bumpMembershipVersion(membership.id, manager)
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'membership',
        resourceId: membership.id,
        beforeSummary: { membershipRoleId: membershipRole.id, roleId: membershipRole.roleId }
      })
    )
  }

  async assignFacility(ctx: AuthContext, membershipId: string, dto: AssignFacilityRequestDto): Promise<MembershipResponseDto> {
    const membership = await this.findMembership(ctx, membershipId)
    const facility = await this.findFacility(ctx, dto.facilityId)
    if (facility.status !== 'active') throw new BadRequestException('Facility is inactive')

    const existing = await this.facilityAssignmentRepository.findOne({
      where: { membershipId: membership.id, facilityId: dto.facilityId }
    })
    if (existing?.status === 'active') throw new ConflictException('Facility already assigned')

    // Una asignación revocada se reactiva en lugar de duplicarse (UNIQUE membership_id + facility_id).
    await this.auditService.audited(
      async manager => {
        const repository = manager.withRepository(this.facilityAssignmentRepository)
        const saved = existing
          ? await repository.save(Object.assign(existing, { status: 'active' as const }))
          : await repository.save(repository.create({ membershipId: membership.id, facilityId: dto.facilityId }))
        await this.bumpMembershipVersion(membership.id, manager)
        return saved
      },
      saved => ({
        action: 'UPDATE',
        resourceType: 'membership',
        resourceId: membership.id,
        afterSummary: { facilityAssignmentId: saved.id, facilityId: saved.facilityId, status: 'active' }
      })
    )
    membership.permissionsVersion += 1

    return this.membershipResponse(membership)
  }

  /** Revoca el acceso a una sede: desactiva la asignación y cierra las sesiones abiertas en esa sede. */
  async revokeFacility(ctx: AuthContext, membershipId: string, facilityId: string): Promise<MembershipResponseDto> {
    const membership = await this.findMembership(ctx, membershipId)
    const assignment = await this.facilityAssignmentRepository.findOne({
      where: { membershipId: membership.id, facilityId, status: 'active' }
    })
    if (!assignment) throw new NotFoundException('Active facility assignment not found')

    assignment.status = 'inactive'
    await this.auditService.audited(
      async manager => {
        await manager.withRepository(this.facilityAssignmentRepository).save(assignment)
        await this.bumpMembershipVersion(membership.id, manager)
        await this.refreshTokenService.revokeForUserTenant(membership.userId, membership.tenantId, manager)
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'membership',
        resourceId: membership.id,
        beforeSummary: { facilityId, status: 'active' },
        afterSummary: { facilityId, status: 'inactive' }
      })
    )
    membership.permissionsVersion += 1

    return this.membershipResponse(membership)
  }

  /** Contextos (tenant/sede) a los que el usuario puede entrar: excluye hospitales y sedes inactivos. */
  async listAvailableContexts(userId: string): Promise<AvailableContext[]> {
    return this.dataSource.transaction(async manager => {
      await manager.query(`SELECT set_config('app.user_id', $1, true)`, [userId])

      const memberships = await manager.getRepository(Membership).find({ where: { userId, status: 'active' } })
      const contexts: AvailableContext[] = []

      for (const membership of memberships) {
        await manager.query(`SELECT set_config('app.tenant_id', $1, true)`, [membership.tenantId])
        const tenant = await manager
          .getRepository(Tenant)
          .findOne({ where: { id: membership.tenantId }, select: { id: true, name: true, status: true } })
        if (tenant?.status !== 'active') continue

        const assignments = await manager
          .getRepository(FacilityAssignment)
          .createQueryBuilder('assignment')
          .innerJoinAndSelect('assignment.facility', 'facility')
          .where('assignment.membership_id = :membershipId', { membershipId: membership.id })
          .andWhere("assignment.status = 'active'")
          .andWhere("facility.status = 'active'")
          .andWhere('facility.tenant_id = :tenantId', { tenantId: membership.tenantId })
          .getMany()

        if (assignments.length === 0) {
          contexts.push({
            tenantId: membership.tenantId,
            tenantName: tenant.name,
            facilityId: null,
            facilityName: null,
            permissionsVersion: membership.permissionsVersion
          })
          continue
        }
        for (const assignment of assignments) {
          contexts.push({
            tenantId: membership.tenantId,
            tenantName: tenant.name,
            facilityId: assignment.facilityId,
            facilityName: assignment.facility.name,
            permissionsVersion: membership.permissionsVersion
          })
        }
      }

      return contexts
    })
  }

  /** Nombres de hospital y sede de un contexto ya validado (para devolverlos junto al contexto activo). */
  async contextNames(userId: string, tenantId: string, facilityId: string | null): Promise<{ tenantName: string; facilityName: string | null }> {
    return this.dataSource.transaction(async manager => {
      await manager.query(`SELECT set_config('app.user_id', $1, true)`, [userId])
      await manager.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId])
      const tenant = await manager.getRepository(Tenant).findOne({ where: { id: tenantId }, select: { id: true, name: true } })
      const facility = facilityId
        ? await manager.getRepository(Facility).findOne({ where: { id: facilityId, tenantId }, select: { id: true, name: true } })
        : null
      return { tenantName: tenant?.name ?? '', facilityName: facility?.name ?? null }
    })
  }

  async getContext(userId: string, tenantId: string, facilityId: string | null) {
    const resolved = await this.accessService.resolve(userId, tenantId, facilityId)
    if (!resolved) throw new ForbiddenException('No active membership for this context')
    return {
      membership: resolved.membership,
      permissionsVersion: resolved.membership.permissionsVersion,
      permissions: resolved.permissions,
      grants: resolved.grants
    }
  }

  private async findFacilitiesByIds(tenantId: string, ids: string[]): Promise<Facility[]> {
    const facilities = await this.facilityRepository.find({
      where: { tenantId, id: In(ids), status: 'active' }
    })
    if (facilities.length !== new Set(ids).size) throw new BadRequestException('Invalid facility id')
    return facilities
  }

  private async createInvitation(
    userId: string,
    tenantId: string,
    createdBy: string | null
  ): Promise<{ id: string; token: string; expiresAt: Date }> {
    await this.invitationRepository.update({ userId, tenantId, acceptedAt: IsNull(), revokedAt: IsNull() }, { revokedAt: new Date() })

    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)
    const inserted = await this.invitationRepository.insert({
      userId,
      tenantId,
      tokenHash: this.hashToken(token),
      expiresAt,
      createdBy
    })
    return { id: inserted.identifiers[0].id as string, token, expiresAt }
  }

  private async sendInvitationLink(email: string, token: string, invitationId: string): Promise<void> {
    const baseUrl = this.configService.get<string>('LOCAL_URL') ?? ''
    await this.emailService.sendInvitationEmail(email, `${baseUrl}/accept-invitation?token=${encodeURIComponent(token)}`, invitationId)
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex')
  }

  private requireTenant(ctx: AuthContext): string {
    if (!ctx.tenantId) throw new ForbiddenException('Active tenant context is required')
    return ctx.tenantId
  }

  private async findFacility(ctx: AuthContext, id: string): Promise<Facility> {
    const tenantId = this.requireTenant(ctx)
    const facility = await this.facilityRepository.findOne({ where: { id, tenantId } })
    if (!facility) throw new NotFoundException('Facility not found')
    return facility
  }

  private async findDepartment(ctx: AuthContext, id: string): Promise<Department> {
    const tenantId = this.requireTenant(ctx)
    const department = await this.departmentRepository.findOne({ where: { id, tenantId } })
    if (!department) throw new NotFoundException('Department not found')
    return department
  }

  private async findRole(ctx: AuthContext, id: string): Promise<Role> {
    const tenantId = this.requireTenant(ctx)
    const role = await this.roleRepository.findOne({ where: { id, tenantId } })
    if (!role) throw new NotFoundException('Role not found')
    return role
  }

  private async findMembership(ctx: AuthContext, id: string): Promise<Membership> {
    const tenantId = this.requireTenant(ctx)
    const membership = await this.membershipRepository.findOne({ where: { id, tenantId } })
    if (!membership) throw new NotFoundException('Membership not found')
    return membership
  }

  private async findRolesByIds(tenantId: string, ids: string[]): Promise<Role[]> {
    const roles = await this.roleRepository.find({ where: { tenantId, id: In(ids), status: 'active' } })
    if (roles.length !== new Set(ids).size) throw new BadRequestException('Invalid role id')
    return roles
  }

  private async resolvePermissions(codes: string[]): Promise<Permission[]> {
    if (codes.length === 0) return []
    const permissions = await this.permissionRepository.find({ where: { code: In(codes) } })
    if (permissions.length !== new Set(codes).size) throw new BadRequestException('Invalid permission code')
    return permissions
  }

  private async roleWithPermissions(role: Role): Promise<RoleResponseDto> {
    const rolePermissions = await this.rolePermissionRepository.find({
      where: { roleId: role.id },
      relations: { permission: true }
    })
    return mapRoleToDto(
      role,
      rolePermissions.map(rolePermission => rolePermission.permission)
    )
  }

  private async membershipResponse(membership: Membership): Promise<MembershipResponseDto> {
    const user = await this.userRepository.findOne({ where: { id: membership.userId } })
    const roles = await this.membershipRoleRepository.find({
      where: { membershipId: membership.id },
      relations: { role: true }
    })
    const assignments = await this.facilityAssignmentRepository.find({
      where: { membershipId: membership.id },
      relations: { facility: true }
    })
    return { ...mapMembershipToDto(membership, user?.email ?? '', roles, assignments), accountStatus: user?.status ?? null }
  }

  /**
   * Protege al administrador del hospital: solo otro `tenant_admin` (o la plataforma) puede suspenderlo,
   * revocarlo o quitarle el rol, y el hospital nunca puede quedar sin un administrador activo.
   */
  private async assertAdminProtection(ctx: AuthContext, target: Membership, change: { losesAccess: boolean }): Promise<void> {
    const tenantId = this.requireTenant(ctx)
    const [row]: Array<{ target_is_admin: boolean; actor_is_admin: boolean; other_admins: number }> = await this.dataSource.query(
      `WITH admins AS (
         SELECT m."id" AS membership_id, m."user_id"
         FROM "memberships" m
         JOIN "membership_roles" mr ON mr."membership_id" = m."id"
         JOIN "roles" r ON r."id" = mr."role_id" AND r."code" = $2 AND r."status" = 'active'
         WHERE m."tenant_id" = $1 AND m."status" = 'active'
       )
       SELECT EXISTS (SELECT 1 FROM admins WHERE membership_id = $3) AS target_is_admin,
              EXISTS (SELECT 1 FROM admins WHERE user_id = $4) AS actor_is_admin,
              (SELECT count(DISTINCT membership_id)::int FROM admins WHERE membership_id <> $3) AS other_admins`,
      [tenantId, TENANT_ADMIN_ROLE.code, target.id, ctx.userId]
    )
    if (!row?.target_is_admin) return
    if (!row.actor_is_admin && !ctx.isPlatformAdmin) {
      throw new ForbiddenException('Only a hospital administrator can change another administrator')
    }
    if (change.losesAccess && row.other_admins === 0) {
      throw new ConflictException('The hospital would be left without an active administrator')
    }
  }

  private async bumpMembershipVersion(membershipId: string, manager: EntityManager = this.dataSource.manager): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(Membership)
      .set({ permissionsVersion: () => 'permissions_version + 1' })
      .where('id = :membershipId', { membershipId })
      .execute()
  }

  private async bumpMembershipsForRole(manager: DataSource['manager'], roleId: string): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(Membership)
      .set({ permissionsVersion: () => 'permissions_version + 1' })
      .where('id IN (SELECT membership_id FROM membership_roles WHERE role_id = :roleId)', { roleId })
      .execute()
  }
}
