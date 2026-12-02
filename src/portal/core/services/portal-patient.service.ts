import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { PatientContext } from '../interfaces/patient-context.interface'

@Injectable()
export class PortalPatientService {
  constructor(
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>
  ) {}

  /** Resuelve el paciente vinculado al usuario dentro del tenant activo. */
  async resolve(userId: string, tenantId: string, facilityId: string | null = null): Promise<PatientContext> {
    if (!tenantId) throw new ForbiddenException('Active tenant context is required')
    const patient = await this.patientRepository.findOne({ where: { userId, tenantId }, select: { id: true } })
    if (!patient) throw new ForbiddenException('The authenticated user is not linked to a patient in this tenant')
    return { patientId: patient.id, userId, tenantId, facilityId }
  }

  /** Obtiene el userId del paciente (null si el paciente no tiene cuenta en el portal). */
  async findUserIdByPatient(patientId: string, tenantId: string): Promise<string | null> {
    const patient = await this.patientRepository.findOne({ where: { id: patientId, tenantId }, select: { id: true, userId: true } })
    return patient?.userId ?? null
  }

  async assertPatientExists(patientId: string, tenantId: string): Promise<void> {
    const exists = await this.patientRepository.exists({ where: { id: patientId, tenantId } })
    if (!exists) throw new NotFoundException('Patient not found')
  }
}
