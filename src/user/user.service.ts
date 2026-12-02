import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull } from 'typeorm'
import { In, Repository } from 'typeorm'
import { CreateUserDto } from './dto/request/create-user-request.dto'
import { UserEntity } from './model/user.entity'
import { hashPassword } from 'src/utils/utils'
import { PatientService } from 'src/patient/patient.service'
import { USER_ROLES } from './enums/user-role.enum'
import { EmailService } from 'src/email/email.service'
import { Membership } from 'src/iam/model/membership.entity'
import { RefreshToken } from 'src/iam/model/refresh-token.entity'
import { UserDetailsResponseDto } from './dto/response/user-details-response.dto'
import { UserResumenResponseDto } from './dto/response/user-resumen-response.dto'
import { mapUserDetailsToDto } from './mapper/user-details-response.mapper'
import { mapUserResumenToDto } from './mapper/user-resumen-response.mapper'
import { mapPatientToDto } from 'src/patient/mapper/patient-response.mapper'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PasswordResetService } from './password-reset/password-reset.service'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly patientService: PatientService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
    private readonly passwordResetService: PasswordResetService
  ) {}

  async createForTenant(createUserDto: CreateUserDto, tenantId: string): Promise<UserDetailsResponseDto> {
    const userId = await this.createRaw(createUserDto)

    let patientDetails = undefined
    try {
      await this.membershipRepository.save(this.membershipRepository.create({ userId, tenantId }))
      if (createUserDto.role === 'patient' && createUserDto.patientDetails) {
        patientDetails = await this.patientService.create(createUserDto.patientDetails, tenantId, userId)
      }
    } catch (error) {
      await this.userRepository.delete(userId)
      throw error
    }

    await this.emailService.sendEmailWelcome(userId, tenantId)

    return mapUserDetailsToDto({
      email: createUserDto.email,
      role: createUserDto.role,
      patientDetails
    })
  }

  async createRaw(createUserDto: CreateUserDto): Promise<string> {
    const existing = await this.userRepository.findOne({ where: { email: createUserDto.email } })
    if (existing) {
      throw new ConflictException('Email already registered')
    }

    const user = this.userRepository.create({
      email: createUserDto.email,
      passwordHash: await hashPassword(createUserDto.password),
      role: createUserDto.role
    })

    const saved = await this.userRepository.save(user)
    return saved.id
  }

  async findById(id: string, tenantId?: string): Promise<UserDetailsResponseDto> {
    if (!UUID_PATTERN.test(id)) return null

    const user = await this.userRepository.findOne({ where: { id } })
    if (!user) return null

    let patientDetails = undefined
    if (user.role === 'patient') {
      const patient = await this.patientService.findByUserId(id, tenantId)
      if (patient) {
        patientDetails = mapPatientToDto(patient)
      }
    }

    return mapUserDetailsToDto({
      email: user.email,
      role: user.role,
      patientDetails
    })
  }

  async findByIdForTenant(id: string, tenantId: string): Promise<UserDetailsResponseDto> {
    if (!(await this.isTenantMember(id, tenantId))) return null
    return this.findById(id, tenantId)
  }

  async findByEmailForTenant(email: string, tenantId: string): Promise<UserDetailsResponseDto> {
    const user = await this.userRepository.findOne({ where: { email } })
    if (!user || !(await this.isTenantMember(user.id, tenantId))) return null
    return this.findByEmailDto(email, tenantId)
  }

  async findAllForTenant(tenantId: string): Promise<UserResumenResponseDto[]> {
    const memberships = await this.membershipRepository.find({
      where: { tenantId, status: 'active' },
      select: { userId: true }
    })
    const ids = memberships.map(membership => membership.userId)
    if (ids.length === 0) return []
    const users = await this.userRepository.find({ where: { id: In(ids) } })
    return users.map(mapUserResumenToDto)
  }

  /**
   * Un administrador NO fija contraseñas ajenas: solo puede enviar al usuario un enlace de un solo uso
   * para que él mismo la elija. Además solo sobre cuentas EXCLUSIVAS de su hospital y no privilegiadas
   * (las cuentas son globales y compartirlas permitiría tomar el acceso en otros hospitales).
   */
  async sendPasswordResetLinkForTenant(id: string, tenantId: string, actorUserId: string): Promise<{ sent: boolean; expiresAt: Date } | null> {
    if (!(await this.isTenantMember(id, tenantId))) return null
    if (id !== actorUserId) await this.assertManageableAccount(id, tenantId, actorUserId)
    const { expiresAt } = await this.passwordResetService.request({ userId: id, origin: 'admin', requestedBy: actorUserId, tenantId })
    return { sent: true, expiresAt }
  }

  /**
   * "Eliminar" un usuario del hospital = revocar su membresía. Nunca se borran datos clínicos
   * (antes se borraba físicamente la ficha de paciente asociada).
   */
  async deleteForTenant(id: string, tenantId: string, actorUserId: string): Promise<boolean> {
    if (!(await this.isTenantMember(id, tenantId))) return false
    if (id === actorUserId) throw new ForbiddenException('You cannot remove your own access')
    await this.assertManageableAccount(id, tenantId, actorUserId)

    await this.membershipRepository
      .createQueryBuilder()
      .update(Membership)
      .set({ status: 'revoked', permissionsVersion: () => 'permissions_version + 1' })
      .where('user_id = :id AND tenant_id = :tenantId', { id, tenantId })
      .execute()
    await this.auditService.audited(
      manager => manager.withRepository(this.refreshTokenRepository).update({ userId: id, tenantId, revokedAt: IsNull() }, { revokedAt: new Date() }),
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'membership',
        resourceId: id,
        tenantId,
        actorUserId,
        afterSummary: { userId: id, status: 'revoked', via: 'DELETE /users/:id' }
      })
    )
    return true
  }

  /** Bloquea la gestión de cuentas compartidas entre hospitales, de plataforma o de administradores del hospital. */
  private async assertManageableAccount(targetUserId: string, tenantId: string, actorUserId: string): Promise<void> {
    // Las membresías de OTROS hospitales están ocultas por RLS en este contexto: la comprobación se hace
    // con alcance de plataforma local a una transacción de solo lectura (no se devuelve ningún dato ajeno).
    const [row]: Array<{ is_platform_admin: boolean; other_tenants: number; target_is_admin: boolean; actor_is_admin: boolean }> =
      await this.userRepository.manager.transaction(async manager => {
        await manager.query("SELECT set_config('app.is_platform', 'true', true)")
        return manager.query(
          `SELECT u."is_platform_admin",
                (SELECT count(*)::int FROM "memberships" m WHERE m."user_id" = u."id" AND m."tenant_id" <> $2 AND m."status" <> 'revoked') AS other_tenants,
                EXISTS (
                  SELECT 1 FROM "memberships" m JOIN "membership_roles" mr ON mr."membership_id" = m."id"
                  JOIN "roles" r ON r."id" = mr."role_id" AND r."code" = 'tenant_admin'
                  WHERE m."user_id" = u."id" AND m."tenant_id" = $2
                ) AS target_is_admin,
                EXISTS (
                  SELECT 1 FROM "memberships" m JOIN "membership_roles" mr ON mr."membership_id" = m."id"
                  JOIN "roles" r ON r."id" = mr."role_id" AND r."code" = 'tenant_admin'
                  WHERE m."user_id" = $3 AND m."tenant_id" = $2 AND m."status" = 'active'
                ) AS actor_is_admin
         FROM "users" u WHERE u."id" = $1`,
          [targetUserId, tenantId, actorUserId]
        )
      })
    if (!row) return
    if (row.is_platform_admin) throw new ForbiddenException('Platform administrator accounts cannot be managed from a hospital')
    if (row.other_tenants > 0) {
      throw new ForbiddenException('This account also belongs to another hospital; the user must reset their own password')
    }
    if (row.target_is_admin && !row.actor_is_admin) throw new ForbiddenException('Only a hospital administrator can manage another administrator')
  }

  async findByIdRaw(id: string): Promise<UserEntity | null> {
    if (!UUID_PATTERN.test(id)) return null
    return this.userRepository.findOne({ where: { id } })
  }

  async findByEmailRaw(email: string): Promise<UserEntity | null> {
    return this.userRepository.findOne({ where: { email } })
  }

  async findByEmailDto(email: string, tenantId?: string): Promise<UserDetailsResponseDto> {
    const user = await this.userRepository.findOne({ where: { email } })
    if (!user) return null

    let patientDetails = undefined
    if (user.role === USER_ROLES[2]) {
      const patient = await this.patientService.findByUserId(user.id, tenantId)
      if (patient) {
        patientDetails = mapPatientToDto(patient)
      }
    }

    return mapUserDetailsToDto({
      email: user.email,
      role: user.role,
      patientDetails
    })
  }

  private async isTenantMember(userId: string, tenantId: string): Promise<boolean> {
    if (!UUID_PATTERN.test(userId)) return false
    const membership = await this.membershipRepository.findOne({
      where: { userId, tenantId, status: 'active' }
    })
    return Boolean(membership)
  }

  async updatePassword(id: string, password: string): Promise<UserResumenResponseDto> {
    const user = await this.findByIdRaw(id)
    if (!user) return null

    user.passwordHash = await hashPassword(password)
    const saved = await this.userRepository.save(user)
    return mapUserResumenToDto(saved)
  }
}
