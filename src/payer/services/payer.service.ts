import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Brackets, IsNull, Repository } from 'typeorm'
import { AuditRecord, AuditService } from 'src/common/logging/audit/audit.service'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { PAYER_DEFAULT_PAYMENT_TERM_DAYS, PayerStatus } from '../constants/payer.constants'
import { CreatePayerRequestDto, UpdatePayerRequestDto } from '../dto/request/create-payer-request.dto'
import { PayerQueryRequestDto } from '../dto/request/payer-query-request.dto'
import { LinkCoveragesResponseDto, PayerCoverageResponseDto, PayerResponseDto, PayerSummaryResponseDto } from '../dto/response/payer-response.dto'
import { PayerActor } from '../interfaces/payer.interface'
import { mapCoverageToDto, mapPayerToDto } from '../mapper/payer-response.mapper'
import { Payer } from '../model/payer.entity'
import { computeNitVerificationDigit, isValidNitVerificationDigit, normalizeName, parseNit } from '../utils/nit.util'

const PG_UNIQUE_VIOLATION = '23505'

@Injectable()
export class PayerService {
  constructor(
    @InjectRepository(Payer)
    private readonly payerRepository: Repository<Payer>,
    @InjectRepository(InsuranceCoverage)
    private readonly coverageRepository: Repository<InsuranceCoverage>,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreatePayerRequestDto, actor: PayerActor): Promise<PayerResponseDto> {
    const { nit, verificationDigit } = this.resolveNit(dto.nit, dto.verificationDigit)
    await this.assertCodeAvailable(actor.tenantId, dto.code)
    const payer = this.payerRepository.create({
      tenantId: actor.tenantId,
      code: dto.code.toUpperCase(),
      nit,
      verificationDigit,
      name: dto.name,
      type: dto.type,
      status: 'active',
      regime: dto.regime ?? null,
      habilitationCode: dto.habilitationCode ?? null,
      address: dto.address ?? null,
      city: dto.city ?? null,
      phone: dto.phone ?? null,
      filingEmail: dto.filingEmail ?? null,
      websiteUrl: dto.websiteUrl ?? null,
      paymentTermDays: dto.paymentTermDays ?? PAYER_DEFAULT_PAYMENT_TERM_DAYS,
      notes: dto.notes ?? null
    })
    const saved = await this.save(payer, created =>
      this.auditEntry('CREATE', created, actor, null, { code: created.code, nit: created.nit, name: created.name, type: created.type })
    )
    return mapPayerToDto(saved)
  }

  async list(query: PayerQueryRequestDto, actor: PayerActor): Promise<PayerResponseDto[]> {
    const qb = this.payerRepository.createQueryBuilder('payer').where('payer.tenantId = :tenantId', { tenantId: actor.tenantId })
    if (query.type) qb.andWhere('payer.type = :type', { type: query.type })
    if (query.status) qb.andWhere('payer.status = :status', { status: query.status })
    if (query.search?.trim()) {
      const term = `%${query.search.trim().replace(/[%_\\]/g, '\\$&')}%`
      qb.andWhere(
        new Brackets(where => {
          where.where('payer.name ILIKE :term', { term }).orWhere('payer.nit ILIKE :term', { term }).orWhere('payer.code ILIKE :term', { term })
        })
      )
    }
    const payers = await qb.orderBy('payer.name', 'ASC').getMany()
    return payers.map(mapPayerToDto)
  }

  async findById(id: string, actor: PayerActor): Promise<PayerResponseDto> {
    return mapPayerToDto(await this.getPayerOrFail(actor.tenantId, id))
  }

  async update(id: string, dto: UpdatePayerRequestDto, actor: PayerActor): Promise<PayerResponseDto> {
    const payer = await this.getPayerOrFail(actor.tenantId, id)
    const before = { code: payer.code, nit: payer.nit, name: payer.name, type: payer.type }
    if (dto.code !== undefined && dto.code.toUpperCase() !== payer.code) {
      await this.assertCodeAvailable(actor.tenantId, dto.code, payer.id)
      payer.code = dto.code.toUpperCase()
    }
    if (dto.nit !== undefined || dto.verificationDigit !== undefined) {
      const resolved = this.resolveNit(
        dto.nit ?? payer.nit,
        dto.verificationDigit ?? (dto.nit === undefined ? (payer.verificationDigit ?? undefined) : undefined)
      )
      payer.nit = resolved.nit
      payer.verificationDigit = resolved.verificationDigit
    }
    if (dto.name !== undefined) payer.name = dto.name
    if (dto.type !== undefined) payer.type = dto.type
    if (dto.regime !== undefined) payer.regime = dto.regime
    if (dto.habilitationCode !== undefined) payer.habilitationCode = dto.habilitationCode
    if (dto.address !== undefined) payer.address = dto.address
    if (dto.city !== undefined) payer.city = dto.city
    if (dto.phone !== undefined) payer.phone = dto.phone
    if (dto.filingEmail !== undefined) payer.filingEmail = dto.filingEmail
    if (dto.websiteUrl !== undefined) payer.websiteUrl = dto.websiteUrl
    if (dto.paymentTermDays !== undefined) payer.paymentTermDays = dto.paymentTermDays
    if (dto.notes !== undefined) payer.notes = dto.notes
    const saved = await this.save(payer, updated =>
      this.auditEntry('UPDATE', updated, actor, before, { code: updated.code, nit: updated.nit, name: updated.name, type: updated.type })
    )
    return mapPayerToDto(saved)
  }

  async setStatus(id: string, status: PayerStatus, actor: PayerActor): Promise<PayerResponseDto> {
    const payer = await this.getPayerOrFail(actor.tenantId, id)
    if (payer.status === status) return mapPayerToDto(payer)
    const before = { status: payer.status }
    payer.status = status
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.payerRepository).save(payer),
      saved => this.auditEntry('STATE_CHANGE', saved, actor, before, { status })
    )
    return mapPayerToDto(saved)
  }

  /** Para otros módulos (convenios, cartera...): pagador del tenant y activo. */
  async getActivePayerOrFail(tenantId: string, payerId: string): Promise<Payer> {
    const payer = await this.getPayerOrFail(tenantId, payerId)
    if (payer.status !== 'active') throw new BadRequestException('Payer is inactive')
    return payer
  }

  async assignCoveragePayer(coverageId: string, payerId: string | null, actor: PayerActor): Promise<PayerCoverageResponseDto> {
    const coverage = await this.coverageRepository.findOne({ where: { id: coverageId, tenantId: actor.tenantId }, relations: { patient: true } })
    if (!coverage) throw new NotFoundException('Insurance coverage not found')
    if (payerId) await this.getActivePayerOrFail(actor.tenantId, payerId)
    const before = { payerId: coverage.payerId }
    await this.auditService.audited(
      manager => manager.withRepository(this.coverageRepository).update({ id: coverage.id, tenantId: actor.tenantId }, { payerId: payerId ?? null }),
      () => ({
        action: 'UPDATE',
        resourceType: 'insurance_coverage',
        resourceId: coverage.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before,
        afterSummary: { payerId: payerId ?? null }
      })
    )
    coverage.payerId = payerId ?? null
    return mapCoverageToDto(coverage)
  }

  /** Migración asistida: coberturas sin pagador cuyo provider_name coincide con el nombre del pagador. */
  async linkCoverages(id: string, dryRun: boolean, actor: PayerActor): Promise<LinkCoveragesResponseDto> {
    const payer = dryRun ? await this.getPayerOrFail(actor.tenantId, id) : await this.getActivePayerOrFail(actor.tenantId, id)
    const target = normalizeName(payer.name)
    const candidates = await this.coverageRepository.find({
      where: { tenantId: actor.tenantId, payerId: IsNull() },
      relations: { patient: true },
      order: { createdAt: 'ASC' }
    })
    const matches = candidates.filter(coverage => normalizeName(coverage.providerName) === target)
    let linked = 0
    if (!dryRun && matches.length > 0) {
      const result = await this.auditService.audited(
        manager =>
          manager
            .withRepository(this.coverageRepository)
            .createQueryBuilder()
            .update(InsuranceCoverage)
            .set({ payerId: payer.id })
            .where('id IN (:...ids)', { ids: matches.map(coverage => coverage.id) })
            .andWhere('tenant_id = :tenantId', { tenantId: actor.tenantId })
            .andWhere('payer_id IS NULL')
            .execute(),
        updated => ({
          action: 'UPDATE',
          resourceType: 'insurance_coverage',
          resourceId: payer.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { payerId: payer.id, linked: updated.affected ?? 0, coverageIds: matches.map(coverage => coverage.id) }
        })
      )
      linked = result.affected ?? 0
      matches.forEach(coverage => (coverage.payerId = payer.id))
    }
    return { dryRun, matched: matches.length, linked, coverages: matches.map(mapCoverageToDto) }
  }

  async listActiveCoverages(id: string, actor: PayerActor): Promise<PayerCoverageResponseDto[]> {
    await this.getPayerOrFail(actor.tenantId, id)
    const coverages = await this.activeCoverageQuery(actor.tenantId)
      .leftJoinAndSelect('coverage.patient', 'patient')
      .andWhere('coverage.payerId = :payerId', { payerId: id })
      .orderBy('patient.lastname', 'ASC')
      .addOrderBy('patient.firstname', 'ASC')
      .getMany()
    return coverages.map(mapCoverageToDto)
  }

  async summary(actor: PayerActor): Promise<PayerSummaryResponseDto> {
    const tenantId = actor.tenantId
    const [byType, byStatus, perPayer, unlinked] = await Promise.all([
      this.countBy(tenantId, 'type'),
      this.countBy(tenantId, 'status'),
      this.payerRepository
        .createQueryBuilder('payer')
        .leftJoin(
          InsuranceCoverage,
          'coverage',
          'coverage.payerId = payer.id AND coverage.isActive = true AND (coverage.validTo IS NULL OR coverage.validTo >= CURRENT_DATE)'
        )
        .select('payer.id', 'payerId')
        .addSelect('payer.code', 'code')
        .addSelect('payer.name', 'name')
        .addSelect('COUNT(coverage.id)', 'activeCoverages')
        .where('payer.tenantId = :tenantId', { tenantId })
        .groupBy('payer.id')
        .addGroupBy('payer.code')
        .addGroupBy('payer.name')
        .orderBy('"activeCoverages"', 'DESC')
        .addOrderBy('payer.name', 'ASC')
        .getRawMany<{ payerId: string; code: string; name: string; activeCoverages: string }>(),
      this.activeCoverageQuery(tenantId).andWhere('coverage.payerId IS NULL').getCount()
    ])
    return {
      total: byStatus.reduce((acc, item) => acc + item.count, 0),
      byType,
      byStatus,
      activeCoveragesByPayer: perPayer.map(row => ({ ...row, activeCoverages: Number(row.activeCoverages) })),
      unlinkedActiveCoverages: unlinked
    }
  }

  private activeCoverageQuery(tenantId: string) {
    return this.coverageRepository
      .createQueryBuilder('coverage')
      .where('coverage.tenantId = :tenantId', { tenantId })
      .andWhere('coverage.isActive = true')
      .andWhere('(coverage.validTo IS NULL OR coverage.validTo >= CURRENT_DATE)')
  }

  private async countBy(tenantId: string, field: 'type' | 'status'): Promise<{ key: string; count: number }[]> {
    const rows = await this.payerRepository
      .createQueryBuilder('payer')
      .select(`payer.${field}`, 'key')
      .addSelect('COUNT(*)', 'count')
      .where('payer.tenantId = :tenantId', { tenantId })
      .groupBy(`payer.${field}`)
      .getRawMany<{ key: string; count: string }>()
    return rows.map(row => ({ key: row.key, count: Number(row.count) }))
  }

  private async getPayerOrFail(tenantId: string, id: string): Promise<Payer> {
    const payer = await this.payerRepository.findOne({ where: { id, tenantId } })
    if (!payer) throw new NotFoundException('Payer not found')
    return payer
  }

  private async assertCodeAvailable(tenantId: string, code: string, excludeId?: string): Promise<void> {
    const existing = await this.payerRepository.findOne({ where: { tenantId, code: code.toUpperCase() } })
    if (existing && existing.id !== excludeId) throw new ConflictException('Payer code already exists')
  }

  /** Valida NIT colombiano; si viene DV (en campo o como "-DV") debe cumplir el algoritmo DIAN. */
  private resolveNit(rawNit: string, rawDv?: string): { nit: string; verificationDigit: string | null } {
    const parsed = parseNit(rawNit)
    if (!/^\d{6,15}$/.test(parsed.nit)) throw new BadRequestException('Invalid NIT: 6-15 digits expected')
    if (rawDv && parsed.verificationDigit && rawDv !== parsed.verificationDigit) {
      throw new BadRequestException('NIT verification digit mismatch')
    }
    const dv = rawDv ?? parsed.verificationDigit
    if (dv && !isValidNitVerificationDigit(parsed.nit, dv)) {
      throw new BadRequestException(`Invalid NIT verification digit (expected ${computeNitVerificationDigit(parsed.nit)})`)
    }
    return { nit: parsed.nit, verificationDigit: dv ?? null }
  }

  /** Guarda el pagador y su auditoría en la misma transacción. */
  private async save(payer: Payer, audit: (saved: Payer) => AuditRecord): Promise<Payer> {
    try {
      return await this.auditService.audited(manager => manager.withRepository(this.payerRepository).save(payer), audit)
    } catch (error) {
      if ((error as { code?: string })?.code === PG_UNIQUE_VIOLATION) throw new ConflictException('Payer code already exists')
      throw error
    }
  }

  /** Registro de auditoría (para usarlo dentro de la transacción del cambio con auditService.audited). */
  private auditEntry(
    action: 'CREATE' | 'UPDATE' | 'STATE_CHANGE',
    payer: Payer,
    actor: PayerActor,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>
  ): AuditRecord {
    return {
      action,
      resourceType: 'payer',
      resourceId: payer.id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      beforeSummary: before,
      afterSummary: after
    }
  }
}
