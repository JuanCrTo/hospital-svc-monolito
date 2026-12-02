import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, IsNull, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { RefreshToken } from 'src/iam/model/refresh-token.entity'
import { PatientContact } from 'src/patient/model/patient-contact.entity'
import { PatientService } from 'src/patient/patient.service'
import { UserEntity } from 'src/user/model/user.entity'
import { comparePassword, hashPassword } from 'src/utils/utils'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { AddMyContactRequestDto, ChangeMyPasswordRequestDto, UpdateMyProfileRequestDto } from './dto/request/update-my-profile-request.dto'
import { PortalContactResponseDto, PortalProfileResponseDto } from './dto/response/portal-profile-response.dto'

const MAX_CONTACTS = 20

@Injectable()
export class ProfileService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(PatientContact)
    private readonly contactRepository: Repository<PatientContact>,
    private readonly patientService: PatientService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async getProfile(patient: PatientContext): Promise<PortalProfileResponseDto> {
    const [user, details] = await Promise.all([
      this.userRepository.findOne({ where: { id: patient.userId }, select: { id: true, email: true } }),
      this.patientService.findById(patient.patientId, patient.tenantId)
    ])
    return { email: user?.email, patient: details }
  }

  async updateProfile(patient: PatientContext, dto: UpdateMyProfileRequestDto): Promise<PortalProfileResponseDto> {
    if (dto.location !== undefined) await this.patientService.update(patient.patientId, patient.tenantId, { location: dto.location })
    return this.getProfile(patient)
  }

  async addContact(patient: PatientContext, dto: AddMyContactRequestDto): Promise<PortalContactResponseDto> {
    const count = await this.contactRepository.count({ where: { tenantId: patient.tenantId, patientId: patient.patientId } })
    if (count >= MAX_CONTACTS) throw new BadRequestException(`A patient can register up to ${MAX_CONTACTS} contacts`)

    try {
      const saved = await this.dataSource.transaction(async manager => {
        const repository = manager.getRepository(PatientContact)
        if (dto.isPrimary) {
          await repository.update({ tenantId: patient.tenantId, patientId: patient.patientId, type: dto.type, isPrimary: true }, { isPrimary: false })
        }
        const created = await repository.save(
          repository.create({
            tenantId: patient.tenantId,
            patientId: patient.patientId,
            type: dto.type,
            value: dto.value,
            isPrimary: dto.isPrimary ?? false
          })
        )
        await this.auditService.record(
          { action: 'CREATE', resourceType: 'patient_contact', resourceId: created.id, tenantId: patient.tenantId },
          manager
        )
        return created
      })
      return { id: saved.id, type: saved.type, value: saved.value, isPrimary: saved.isPrimary, createdAt: saved.createdAt }
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('This contact is already registered')
      throw error
    }
  }

  async removeContact(patient: PatientContext, contactId: string): Promise<void> {
    await this.auditService.audited(
      async manager => {
        const result = await manager
          .withRepository(this.contactRepository)
          .delete({ id: contactId, tenantId: patient.tenantId, patientId: patient.patientId })
        if (!result.affected) throw new NotFoundException('Contact not found')
      },
      () => ({ action: 'DELETE', resourceType: 'patient_contact', resourceId: contactId, tenantId: patient.tenantId })
    )
  }

  /** Cambia la contraseña y revoca todas las sesiones (refresh tokens) activas del usuario. */
  async changePassword(patient: PatientContext, dto: ChangeMyPasswordRequestDto): Promise<void> {
    if (dto.currentPassword === dto.newPassword) throw new BadRequestException('The new password must be different from the current one')
    const user = await this.userRepository.findOne({ where: { id: patient.userId } })
    if (!user) throw new NotFoundException('User not found')
    if (!(await comparePassword(dto.currentPassword, user.passwordHash))) throw new BadRequestException('Current password is incorrect')

    await this.dataSource.transaction(async manager => {
      await manager.getRepository(UserEntity).update({ id: user.id }, { passwordHash: await hashPassword(dto.newPassword) })
      await manager.getRepository(RefreshToken).update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() })
      await this.auditService.record(
        { action: 'UPDATE', resourceType: 'user', resourceId: user.id, tenantId: patient.tenantId, afterSummary: { passwordChanged: true } },
        manager
      )
    })
  }
}
