import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { getLogContext } from 'src/common/logging/log-context.storage'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { EmailService } from 'src/email/email.service'
import { Membership } from 'src/iam/model/membership.entity'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PatientService } from 'src/patient/patient.service'
import { UserEntity } from 'src/user/model/user.entity'
import { hashPassword } from 'src/utils/utils'
import { PatientPortalRoleService } from '../core/services/patient-portal-role.service'
import { PublicTenantService } from '../core/services/public-tenant.service'
import { RegistrationResult } from './interfaces/registration.interface'
import { SelfRegisterRequestDto } from './dto/request/self-register-request.dto'
import { PortalAccessResponseDto, SelfRegisterResponseDto } from './dto/response/self-register-response.dto'

@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name)

  constructor(
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
    private readonly patientService: PatientService,
    private readonly portalRoleService: PatientPortalRoleService,
    private readonly publicTenantService: PublicTenantService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  /**
   * Autorregistro: crea usuario (rol paciente), membresía activa con el rol `patient_portal`
   * y la ficha del paciente en una sola transacción.
   */
  async selfRegister(dto: SelfRegisterRequestDto): Promise<SelfRegisterResponseDto> {
    const email = dto.email.trim()
    let result: RegistrationResult

    try {
      result = await this.dataSource.transaction(async manager => {
        const tenant = await this.publicTenantService.enterTenantBySlug(manager, dto.hospitalSlug)

        const users = manager.getRepository(UserEntity)
        if (await users.exists({ where: { email } })) {
          throw new ConflictException('Email already registered; sign in instead')
        }

        const patients = manager.getRepository(PatientEntity)
        if (await patients.exists({ where: { tenantId: tenant.id, identification: dto.patient.identification } })) {
          throw new ConflictException('A patient with this identification already exists; ask the hospital to enable your portal access')
        }

        const user = await users.save(users.create({ email, passwordHash: await hashPassword(dto.password), role: 'patient', status: 'active' }))
        await applyRlsContext(manager, { tenantId: tenant.id, userId: user.id })

        const memberships = manager.getRepository(Membership)
        const membership = await memberships.save(memberships.create({ userId: user.id, tenantId: tenant.id, status: 'active' }))
        await this.portalRoleService.assignToMembership(manager, tenant.id, membership.id)

        const patientId = await this.patientService.createInTransaction(manager, dto.patient, tenant.id, user.id)
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'patient',
            resourceId: patientId,
            tenantId: tenant.id,
            actorUserId: user.id,
            afterSummary: { selfRegistered: true, userId: user.id, identificationType: dto.patient.identificationType }
          },
          manager
        )
        return { tenantId: tenant.id, userId: user.id, patientId }
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Email or patient identification already registered')
      throw error
    }

    this.bindLogContext(result)
    await this.sendWelcome(result)

    return { ...result, email, nextStep: 'sign_in' }
  }

  /**
   * Habilita el portal a un paciente creado por el personal que ya tiene usuario vinculado
   * (p. ej. registrado desde /users con rol patient).
   */
  async grantPortalAccess(patientId: string, tenantId: string): Promise<PortalAccessResponseDto> {
    const patient = await this.patientRepository.findOne({ where: { id: patientId, tenantId } })
    if (!patient) throw new NotFoundException('Patient not found')
    if (!patient.userId) throw new BadRequestException('The patient has no user account; the patient must self-register or be created with a user')

    await this.dataSource.transaction(async manager => {
      const memberships = manager.getRepository(Membership)
      let membership = await memberships.findOne({ where: { userId: patient.userId, tenantId } })
      if (!membership) membership = await memberships.save(memberships.create({ userId: patient.userId, tenantId, status: 'active' }))
      if (membership.status !== 'active') throw new ConflictException(`Membership is ${membership.status}`)

      await this.portalRoleService.assignToMembership(manager, tenantId, membership.id)
      await memberships.increment({ id: membership.id }, 'permissionsVersion', 1)
      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'patient',
          resourceId: patientId,
          tenantId,
          afterSummary: { portalAccessGranted: true, userId: patient.userId }
        },
        manager
      )
    })
    return { patientId, userId: patient.userId, portalEnabled: true }
  }

  private bindLogContext(result: RegistrationResult): void {
    const logContext = getLogContext()
    if (!logContext) return
    logContext.actorUserId = result.userId
    logContext.tenantId = result.tenantId
    logContext.facilityId = null
    logContext.isPlatformAdmin = false
  }

  private async sendWelcome(result: RegistrationResult): Promise<void> {
    try {
      await this.emailService.sendEmailWelcome(result.userId, result.tenantId)
    } catch (error) {
      this.logger.warn(`Welcome email not queued for user ${result.userId}: ${(error as Error).message}`)
    }
  }
}
