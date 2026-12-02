import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Not, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { MAX_EMERGENCY_CONTACTS } from '../constants/contact.constants'
import { PatientEmergencyContact } from '../model/patient-emergency-contact.entity'
import { CreateEmergencyContactRequestDto, UpdateEmergencyContactRequestDto } from '../dto/request/emergency-contact-request.dto'
import { EmergencyContactResponseDto } from '../dto/response/contact-response.dto'
import { mapEmergencyContactToDto } from '../mapper/contact-response.mapper'

@Injectable()
export class EmergencyContactService {
  constructor(
    @InjectRepository(PatientEmergencyContact)
    private readonly contactRepository: Repository<PatientEmergencyContact>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async list(tenantId: string, patientId: string): Promise<EmergencyContactResponseDto[]> {
    const contacts = await this.contactRepository.find({
      where: { tenantId, patientId },
      order: { isPrimary: 'DESC', createdAt: 'ASC' }
    })
    return contacts.map(mapEmergencyContactToDto)
  }

  async create(dto: CreateEmergencyContactRequestDto, tenantId: string, patientId: string): Promise<EmergencyContactResponseDto> {
    const saved = await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(PatientEmergencyContact)
        const count = await repository.count({ where: { tenantId, patientId } })
        if (count >= MAX_EMERGENCY_CONTACTS) throw new ConflictException(`A patient can register up to ${MAX_EMERGENCY_CONTACTS} emergency contacts`)

        const isPrimary = dto.isPrimary ?? count === 0
        // Se degrada primero para respetar el índice único parcial (un solo principal por paciente).
        if (isPrimary) await this.demoteOthers(manager, tenantId, patientId)
        return repository.save(
          repository.create({
            tenantId,
            patientId,
            fullName: dto.fullName,
            relationship: dto.relationship,
            phone: dto.phone,
            alternatePhone: dto.alternatePhone ?? null,
            email: dto.email ?? null,
            isPrimary
          })
        )
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'patient_emergency_contact',
        resourceId: saved.id,
        tenantId,
        afterSummary: { patientId }
      })
    )
    return mapEmergencyContactToDto(saved)
  }

  async update(id: string, dto: UpdateEmergencyContactRequestDto, tenantId: string, patientId: string): Promise<EmergencyContactResponseDto> {
    const saved = await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(PatientEmergencyContact)
        const contact = await repository.findOne({ where: { id, tenantId, patientId } })
        if (!contact) throw new NotFoundException('Emergency contact not found')

        if (dto.fullName !== undefined) contact.fullName = dto.fullName
        if (dto.relationship !== undefined) contact.relationship = dto.relationship
        if (dto.phone !== undefined) contact.phone = dto.phone
        if (dto.alternatePhone !== undefined) contact.alternatePhone = dto.alternatePhone || null
        if (dto.email !== undefined) contact.email = dto.email || null
        if (dto.isPrimary !== undefined) contact.isPrimary = dto.isPrimary

        if (contact.isPrimary) await this.demoteOthers(manager, tenantId, patientId, contact.id)
        return repository.save(contact)
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'patient_emergency_contact',
        resourceId: id,
        tenantId,
        afterSummary: { patientId }
      })
    )
    return mapEmergencyContactToDto(saved)
  }

  async remove(id: string, tenantId: string, patientId: string): Promise<void> {
    await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(PatientEmergencyContact)
        const contact = await repository.findOne({ where: { id, tenantId, patientId } })
        if (!contact) throw new NotFoundException('Emergency contact not found')
        await repository.delete({ id: contact.id })

        if (contact.isPrimary) {
          const next = await repository.findOne({ where: { tenantId, patientId }, order: { createdAt: 'ASC' } })
          if (next) await repository.update({ id: next.id }, { isPrimary: true })
        }
      },
      () => ({
        action: 'DELETE',
        resourceType: 'patient_emergency_contact',
        resourceId: id,
        tenantId,
        afterSummary: { patientId }
      })
    )
  }

  private async demoteOthers(manager: EntityManager, tenantId: string, patientId: string, keepId?: string): Promise<void> {
    const where = keepId ? { tenantId, patientId, isPrimary: true, id: Not(keepId) } : { tenantId, patientId, isPrimary: true }
    await manager.getRepository(PatientEmergencyContact).update(where, { isPrimary: false })
  }
}
