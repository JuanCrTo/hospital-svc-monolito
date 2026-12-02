import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { Specialty } from '../model/specialty.entity'
import { CreateSpecialtyRequestDto } from '../dto/request/create-specialty-request.dto'
import { UpdateSpecialtyRequestDto } from '../dto/request/update-specialty-request.dto'
import { SpecialtyResponseDto } from '../dto/response/specialty-response.dto'
import { mapSpecialtyToDto } from '../mapper/directory-response.mapper'

@Injectable()
export class SpecialtyService {
  constructor(
    @InjectRepository(Specialty)
    private readonly specialtyRepository: Repository<Specialty>,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateSpecialtyRequestDto, tenantId: string): Promise<SpecialtyResponseDto> {
    try {
      const saved = await this.auditService.audited(
        manager =>
          manager.withRepository(this.specialtyRepository).save(
            this.specialtyRepository.create({
              tenantId,
              code: dto.code.toUpperCase(),
              name: dto.name,
              description: dto.description ?? null,
              status: dto.status ?? 'active'
            })
          ),
        saved => ({
          action: 'CREATE',
          resourceType: 'specialty',
          resourceId: saved.id,
          tenantId,
          afterSummary: { code: saved.code }
        })
      )
      return mapSpecialtyToDto(saved)
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Specialty code already exists')
      throw error
    }
  }

  async list(tenantId: string, includeInactive = false): Promise<SpecialtyResponseDto[]> {
    const specialties = await this.specialtyRepository.find({
      where: includeInactive ? { tenantId } : { tenantId, status: 'active' },
      order: { name: 'ASC' }
    })
    return specialties.map(mapSpecialtyToDto)
  }

  async findById(id: string, tenantId: string): Promise<SpecialtyResponseDto> {
    return mapSpecialtyToDto(await this.getOrFail(id, tenantId))
  }

  async update(id: string, dto: UpdateSpecialtyRequestDto, tenantId: string): Promise<SpecialtyResponseDto> {
    const specialty = await this.getOrFail(id, tenantId)
    const before = { name: specialty.name, status: specialty.status }
    if (dto.name !== undefined) specialty.name = dto.name
    if (dto.description !== undefined) specialty.description = dto.description
    if (dto.status !== undefined) specialty.status = dto.status
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.specialtyRepository).save(specialty),
      saved => ({
        action: 'UPDATE',
        resourceType: 'specialty',
        resourceId: saved.id,
        tenantId,
        beforeSummary: before,
        afterSummary: { name: saved.name, status: saved.status }
      })
    )
    return mapSpecialtyToDto(saved)
  }

  /** Devuelve las especialidades activas solicitadas o lanza 400 si alguna no existe. */
  async findActiveByIds(ids: string[], tenantId: string): Promise<Specialty[]> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return []
    const specialties = await this.specialtyRepository.find({ where: { tenantId, id: In(unique), status: 'active' } })
    if (specialties.length !== unique.length) throw new BadRequestException('Invalid or inactive specialty id')
    return specialties
  }

  private async getOrFail(id: string, tenantId: string): Promise<Specialty> {
    const specialty = await this.specialtyRepository.findOne({ where: { id, tenantId } })
    if (!specialty) throw new NotFoundException('Specialty not found')
    return specialty
  }
}
