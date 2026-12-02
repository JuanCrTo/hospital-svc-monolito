import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository, SelectQueryBuilder } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Facility } from 'src/facility/model/facility.entity'
import { PublicTenantService } from 'src/portal/core/services/public-tenant.service'
import { ContactChannelFilters } from '../interfaces/contact.interface'
import { ContactChannel } from '../model/contact-channel.entity'
import { CreateContactChannelRequestDto, UpdateContactChannelRequestDto } from '../dto/request/contact-channel-request.dto'
import { ContactChannelResponseDto } from '../dto/response/contact-response.dto'
import { mapContactChannelToDto } from '../mapper/contact-response.mapper'

@Injectable()
export class ContactChannelService {
  constructor(
    @InjectRepository(ContactChannel)
    private readonly channelRepository: Repository<ContactChannel>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    private readonly publicTenantService: PublicTenantService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateContactChannelRequestDto, tenantId: string): Promise<ContactChannelResponseDto> {
    if (dto.facilityId) {
      const exists = await this.facilityRepository.exists({ where: { id: dto.facilityId, tenantId } })
      if (!exists) throw new BadRequestException('Facility not found')
    }
    const saved = await this.auditService.audited(
      manager =>
        manager.withRepository(this.channelRepository).save(
          this.channelRepository.create({
            tenantId,
            facilityId: dto.facilityId ?? null,
            type: dto.type,
            label: dto.label,
            phone: dto.phone ?? null,
            email: dto.email ?? null,
            address: dto.address ?? null,
            availability: dto.availability ?? null,
            isEmergency: dto.isEmergency ?? ['emergency', 'ambulance'].includes(dto.type),
            displayOrder: dto.displayOrder ?? 0,
            status: dto.status ?? 'active'
          })
        ),
      saved => ({
        action: 'CREATE',
        resourceType: 'contact_channel',
        resourceId: saved.id,
        tenantId,
        afterSummary: { type: saved.type }
      })
    )
    return mapContactChannelToDto(saved)
  }

  async update(id: string, dto: UpdateContactChannelRequestDto, tenantId: string): Promise<ContactChannelResponseDto> {
    const channel = await this.channelRepository.findOne({ where: { id, tenantId } })
    if (!channel) throw new NotFoundException('Contact channel not found')

    if (dto.type !== undefined) channel.type = dto.type
    if (dto.label !== undefined) channel.label = dto.label
    if (dto.phone !== undefined) channel.phone = dto.phone || null
    if (dto.email !== undefined) channel.email = dto.email || null
    if (dto.address !== undefined) channel.address = dto.address
    if (dto.availability !== undefined) channel.availability = dto.availability
    if (dto.isEmergency !== undefined) channel.isEmergency = dto.isEmergency
    if (dto.displayOrder !== undefined) channel.displayOrder = dto.displayOrder
    if (dto.status !== undefined) channel.status = dto.status
    if (!channel.phone && !channel.email) throw new BadRequestException('A contact channel requires a phone or an email')

    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.channelRepository).save(channel),
      saved => ({ action: 'UPDATE', resourceType: 'contact_channel', resourceId: saved.id, tenantId })
    )
    return mapContactChannelToDto(saved)
  }

  async list(tenantId: string, filters: ContactChannelFilters = {}): Promise<ContactChannelResponseDto[]> {
    const channels = await this.buildQuery(this.channelRepository.createQueryBuilder('channel'), tenantId, filters).getMany()
    return channels.map(mapContactChannelToDto)
  }

  /** Endpoint público: resuelve el hospital por slug y devuelve solo canales activos. */
  async listPublic(slug: string, filters: ContactChannelFilters = {}): Promise<ContactChannelResponseDto[]> {
    return this.dataSource.transaction(async manager => {
      const tenant = await this.publicTenantService.enterTenantBySlug(manager, slug)
      const query = manager.getRepository(ContactChannel).createQueryBuilder('channel')
      const channels = await this.buildQuery(query, tenant.id, { ...filters, includeInactive: false }).getMany()
      return channels.map(mapContactChannelToDto)
    })
  }

  private buildQuery(
    query: SelectQueryBuilder<ContactChannel>,
    tenantId: string,
    filters: ContactChannelFilters
  ): SelectQueryBuilder<ContactChannel> {
    query.where('channel.tenant_id = :tenantId', { tenantId })
    if (!filters.includeInactive) query.andWhere("channel.status = 'active'")
    if (filters.facilityId) query.andWhere('(channel.facility_id IS NULL OR channel.facility_id = :facilityId)', { facilityId: filters.facilityId })
    if (filters.type) query.andWhere('channel.type = :type', { type: filters.type })
    if (filters.emergencyOnly) query.andWhere('channel.is_emergency = true')
    return query.orderBy('channel.is_emergency', 'DESC').addOrderBy('channel.display_order', 'ASC').addOrderBy('channel.label', 'ASC')
  }
}
