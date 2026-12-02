import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { Membership } from 'src/iam/model/membership.entity'
import { ProviderProfile } from '../model/provider-profile.entity'
import { ProviderDirectoryFilters, ProviderFacilityRow } from '../interfaces/directory.interface'
import { CreateProviderProfileRequestDto } from '../dto/request/create-provider-profile-request.dto'
import { UpdateProviderProfileRequestDto } from '../dto/request/update-provider-profile-request.dto'
import { ProviderFacilityDto, ProviderProfileResponseDto } from '../dto/response/provider-profile-response.dto'
import { mapProviderProfileToDto } from '../mapper/directory-response.mapper'
import { SpecialtyService } from './specialty.service'

const PROVIDER_FACILITIES_SQL = `
  SELECT m."user_id" AS provider_user_id, f."id" AS facility_id, f."name" AS facility_name
  FROM "memberships" m
  JOIN "facility_assignments" fa ON fa."membership_id" = m."id" AND fa."status" = 'active'
  JOIN "facilities" f ON f."id" = fa."facility_id" AND f."status" = 'active'
  WHERE m."tenant_id" = $1 AND m."status" = 'active' AND m."user_id" = ANY($2::uuid[])
  ORDER BY f."name" ASC
`

@Injectable()
export class ProviderDirectoryService {
  constructor(
    @InjectRepository(ProviderProfile)
    private readonly profileRepository: Repository<ProviderProfile>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly specialtyService: SpecialtyService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateProviderProfileRequestDto, tenantId: string): Promise<ProviderProfileResponseDto> {
    const membership = await this.membershipRepository.findOne({ where: { userId: dto.userId, tenantId, status: 'active' } })
    if (!membership) throw new BadRequestException('User is not an active member of the tenant')
    const specialties = await this.specialtyService.findActiveByIds(dto.specialtyIds, tenantId)

    try {
      const saved = await this.auditService.audited(
        manager =>
          manager.withRepository(this.profileRepository).save(
            this.profileRepository.create({
              tenantId,
              userId: dto.userId,
              displayName: dto.displayName,
              professionalTitle: dto.professionalTitle,
              licenseNumber: dto.licenseNumber ?? null,
              bio: dto.bio ?? null,
              yearsOfExperience: dto.yearsOfExperience ?? null,
              languages: dto.languages ?? null,
              photoUrl: dto.photoUrl ?? null,
              acceptsOnlineBooking: dto.acceptsOnlineBooking ?? true,
              status: dto.status ?? 'active',
              specialties
            })
          ),
        saved => ({
          action: 'CREATE',
          resourceType: 'provider_profile',
          resourceId: saved.id,
          tenantId,
          afterSummary: { userId: saved.userId, specialtyIds: specialties.map(s => s.id) }
        })
      )
      return this.findById(saved.id, tenantId, true)
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('The user already has a provider profile')
      throw error
    }
  }

  async update(id: string, dto: UpdateProviderProfileRequestDto, tenantId: string): Promise<ProviderProfileResponseDto> {
    const profile = await this.getOrFail(id, tenantId, true)
    if (dto.displayName !== undefined) profile.displayName = dto.displayName
    if (dto.professionalTitle !== undefined) profile.professionalTitle = dto.professionalTitle
    if (dto.licenseNumber !== undefined) profile.licenseNumber = dto.licenseNumber
    if (dto.bio !== undefined) profile.bio = dto.bio
    if (dto.yearsOfExperience !== undefined) profile.yearsOfExperience = dto.yearsOfExperience
    if (dto.languages !== undefined) profile.languages = dto.languages
    if (dto.photoUrl !== undefined) profile.photoUrl = dto.photoUrl
    if (dto.acceptsOnlineBooking !== undefined) profile.acceptsOnlineBooking = dto.acceptsOnlineBooking
    if (dto.status !== undefined) profile.status = dto.status
    if (dto.specialtyIds !== undefined) profile.specialties = await this.specialtyService.findActiveByIds(dto.specialtyIds, tenantId)

    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.profileRepository).save(profile),
      saved => ({
        action: 'UPDATE',
        resourceType: 'provider_profile',
        resourceId: saved.id,
        tenantId,
        afterSummary: { status: saved.status, acceptsOnlineBooking: saved.acceptsOnlineBooking }
      })
    )
    return this.findById(saved.id, tenantId, true)
  }

  async list(tenantId: string, filters: ProviderDirectoryFilters = {}): Promise<ProviderProfileResponseDto[]> {
    const query = this.profileRepository
      .createQueryBuilder('profile')
      .leftJoinAndSelect('profile.specialties', 'specialty', "specialty.status = 'active'")
      .where('profile.tenant_id = :tenantId', { tenantId })

    if (!filters.includeInactive) query.andWhere("profile.status = 'active'")
    if (filters.onlyBookable) query.andWhere('profile.accepts_online_booking = true')
    if (filters.specialtyId) {
      query.andWhere(
        'EXISTS (SELECT 1 FROM "provider_specialties" ps WHERE ps."provider_profile_id" = profile.id AND ps."specialty_id" = :specialtyId)',
        { specialtyId: filters.specialtyId }
      )
    }
    if (filters.facilityId) {
      query.andWhere(
        `EXISTS (
          SELECT 1 FROM "memberships" m
          JOIN "facility_assignments" fa ON fa."membership_id" = m."id" AND fa."status" = 'active'
          WHERE m."user_id" = profile.user_id AND m."tenant_id" = profile.tenant_id AND m."status" = 'active' AND fa."facility_id" = :facilityId
        )`,
        { facilityId: filters.facilityId }
      )
    }
    if (filters.search) {
      const term = `%${filters.search.replace(/[\\%_]/g, char => `\\${char}`)}%`
      query.andWhere('(profile.display_name ILIKE :term OR profile.professional_title ILIKE :term)', { term })
    }

    const profiles = await query.orderBy('profile.display_name', 'ASC').getMany()
    const facilities = await this.facilitiesByProvider(
      tenantId,
      profiles.map(p => p.userId)
    )
    return profiles.map(profile => mapProviderProfileToDto(profile, facilities.get(profile.userId) ?? []))
  }

  async findById(id: string, tenantId: string, includeInactive = false): Promise<ProviderProfileResponseDto> {
    const profile = await this.getOrFail(id, tenantId, includeInactive)
    const facilities = await this.facilitiesByProvider(tenantId, [profile.userId])
    return mapProviderProfileToDto(profile, facilities.get(profile.userId) ?? [])
  }

  /** Perfil activo que acepta agendamiento en línea (usado por el portal antes de reservar). */
  async getBookableProfile(id: string, tenantId: string): Promise<ProviderProfile> {
    const profile = await this.getOrFail(id, tenantId, false)
    if (!profile.acceptsOnlineBooking) throw new BadRequestException('This provider does not accept online booking')
    return profile
  }

  async assertBookableProvider(providerUserId: string, tenantId: string): Promise<void> {
    const profile = await this.profileRepository.findOne({ where: { userId: providerUserId, tenantId, status: 'active' } })
    if (!profile) throw new BadRequestException('Provider is not available in the directory')
    if (!profile.acceptsOnlineBooking) throw new BadRequestException('This provider does not accept online booking')
  }

  private async getOrFail(id: string, tenantId: string, includeInactive: boolean): Promise<ProviderProfile> {
    const profile = await this.profileRepository.findOne({
      where: includeInactive ? { id, tenantId } : { id, tenantId, status: 'active' },
      relations: { specialties: true }
    })
    if (!profile) throw new NotFoundException('Provider not found')
    return profile
  }

  private async facilitiesByProvider(tenantId: string, userIds: string[]): Promise<Map<string, ProviderFacilityDto[]>> {
    const result = new Map<string, ProviderFacilityDto[]>()
    if (userIds.length === 0) return result
    const rows: ProviderFacilityRow[] = await this.dataSource.query(PROVIDER_FACILITIES_SQL, [tenantId, userIds])
    for (const row of rows) {
      const list = result.get(row.provider_user_id) ?? []
      list.push({ id: row.facility_id, name: row.facility_name })
      result.set(row.provider_user_id, list)
    }
    return result
  }
}
