import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Brackets, DataSource, EntityManager, In, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Facility } from 'src/facility/model/facility.entity'
import { Payer } from 'src/payer/model/payer.entity'
import {
  AGREEMENT_EDITABLE_STATUSES,
  AGREEMENT_EXPIRING_DEFAULT_DAYS,
  AGREEMENT_TRANSITIONS,
  AgreementStatus
} from '../constants/agreement.constants'
import { CreateAgreementRequestDto, UpdateAgreementRequestDto } from '../dto/request/create-agreement-request.dto'
import { AgreementTariffLineRequestDto, UpsertAgreementTariffsRequestDto } from '../dto/request/agreement-tariff-request.dto'
import {
  AgreementConsumptionResponseDto,
  AgreementExpiringResponseDto,
  AgreementQuoteResponseDto,
  AgreementResponseDto,
  AgreementTariffResponseDto
} from '../dto/response/agreement-response.dto'
import { AgreementActor, AgreementFilters, AgreementQuoteParams } from '../interfaces/agreement.interface'
import { mapAgreementToDto, mapTariffToDto, todayIso } from '../mapper/agreement-response.mapper'
import { AgreementTariff } from '../model/agreement-tariff.entity'
import { Agreement } from '../model/agreement.entity'

/** Umbral de alerta de consumo frente al techo (%). */
const CONSUMPTION_WARNING_PERCENT = 80

@Injectable()
export class AgreementService {
  constructor(
    @InjectRepository(Agreement)
    private readonly agreementRepository: Repository<Agreement>,
    @InjectRepository(AgreementTariff)
    private readonly tariffRepository: Repository<AgreementTariff>,
    @InjectRepository(Payer)
    private readonly payerRepository: Repository<Payer>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  // ── Convenios ────────────────────────────────────────────────────────────

  async create(dto: CreateAgreementRequestDto, actor: AgreementActor): Promise<AgreementResponseDto> {
    this.assertTenant(actor)
    this.assertDates(dto.validFrom, dto.validTo)
    await this.assertPayer(dto.payerId, actor.tenantId)
    const facilities = await this.resolveFacilities(dto.facilityIds ?? [], actor.tenantId)
    await this.assertCodeAvailable(dto.code, actor.tenantId)

    const saved = await this.dataSource.transaction(async manager => {
      const created = await manager.withRepository(this.agreementRepository).save(
        this.agreementRepository.create({
          tenantId: actor.tenantId,
          code: dto.code.trim(),
          name: dto.name.trim(),
          payerId: dto.payerId,
          modality: dto.modality,
          regime: dto.regime,
          validFrom: dto.validFrom.slice(0, 10),
          validTo: dto.validTo.slice(0, 10),
          baseManual: dto.baseManual,
          manualAdjustmentPercent: dto.manualAdjustmentPercent ?? 0,
          ceilingValue: dto.ceilingValue ?? null,
          assignedPopulation: dto.assignedPopulation ?? null,
          capitationValue: dto.capitationValue ?? null,
          paymentTermDays: dto.paymentTermDays ?? 30,
          requiresPriorAuthorization: dto.requiresPriorAuthorization ?? false,
          status: 'borrador',
          supportDocument: dto.supportDocument ?? null,
          notes: dto.notes ?? null,
          facilities,
          createdBy: actor.userId
        })
      )
      await this.audit('CREATE', created.id, actor, { code: created.code, payerId: created.payerId, modality: created.modality }, manager)
      return created
    })
    return this.findById(saved.id, actor, false)
  }

  async update(id: string, dto: UpdateAgreementRequestDto, actor: AgreementActor): Promise<AgreementResponseDto> {
    this.assertTenant(actor)
    const agreement = await this.getOrFail(id, actor.tenantId, true)
    if (!AGREEMENT_EDITABLE_STATUSES.includes(agreement.status))
      throw new ConflictException(`Agreement in status '${agreement.status}' cannot be edited`)

    const validFrom = dto.validFrom?.slice(0, 10) ?? agreement.validFrom
    const validTo = dto.validTo?.slice(0, 10) ?? agreement.validTo
    this.assertDates(validFrom, validTo)

    const { facilityIds, ...fields } = dto
    Object.assign(agreement, fields, { validFrom, validTo, updatedBy: actor.userId })
    if (facilityIds !== undefined) agreement.facilities = await this.resolveFacilities(facilityIds, actor.tenantId)

    await this.dataSource.transaction(async manager => {
      // Si sigue vigente y cambian vigencia/modalidad, revalida solapamiento
      if (agreement.status === 'vigente') await this.assertNoOverlap(manager, agreement)
      await manager.save(Agreement, agreement)
      await this.audit('UPDATE', id, actor, { fields: Object.keys(dto) }, manager)
    })
    return this.findById(id, actor, false)
  }

  async list(filters: AgreementFilters, actor: AgreementActor): Promise<AgreementResponseDto[]> {
    this.assertTenant(actor)
    const today = todayIso()
    const page = filters.page ?? 1
    const limit = filters.limit ?? 50
    const qb = this.agreementRepository
      .createQueryBuilder('agreement')
      .leftJoinAndSelect('agreement.payer', 'payer')
      .leftJoinAndSelect('agreement.facilities', 'facility')
      .where('agreement.tenantId = :tenantId', { tenantId: actor.tenantId })

    if (filters.payerId) qb.andWhere('agreement.payerId = :payerId', { payerId: filters.payerId })
    if (filters.modality) qb.andWhere('agreement.modality = :modality', { modality: filters.modality })
    if (filters.regime) qb.andWhere('agreement.regime = :regime', { regime: filters.regime })
    if (filters.status === 'vencido') qb.andWhere(`agreement.status = 'vigente' AND agreement.validTo < :today`, { today })
    else if (filters.status === 'vigente') qb.andWhere(`agreement.status = 'vigente' AND agreement.validTo >= :today`, { today })
    else if (filters.status) qb.andWhere('agreement.status = :status', { status: filters.status })
    if (filters.search) {
      qb.andWhere(
        new Brackets(w => w.where('agreement.code ILIKE :search', { search: `%${filters.search}%` }).orWhere('agreement.name ILIKE :search'))
      )
    }

    const rows = await qb
      .orderBy('agreement.validTo', 'DESC')
      .addOrderBy('agreement.code', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany()
    return rows.map(mapAgreementToDto)
  }

  async findById(id: string, actor: AgreementActor, audit = true): Promise<AgreementResponseDto> {
    this.assertTenant(actor)
    const agreement = await this.agreementRepository.findOne({
      where: { id, tenantId: actor.tenantId },
      relations: { payer: true, facilities: true, tariffs: true },
      order: { tariffs: { serviceCode: 'ASC' } }
    })
    if (!agreement) throw new NotFoundException('Agreement not found')
    if (audit) await this.audit('READ', id, actor)
    return mapAgreementToDto(agreement)
  }

  // ── Máquina de estados ───────────────────────────────────────────────────

  async activate(id: string, actor: AgreementActor, reason?: string): Promise<AgreementResponseDto> {
    return this.transition(id, 'vigente', actor, reason)
  }

  async suspend(id: string, actor: AgreementActor, reason?: string): Promise<AgreementResponseDto> {
    return this.transition(id, 'suspendido', actor, reason)
  }

  async terminate(id: string, actor: AgreementActor, reason?: string): Promise<AgreementResponseDto> {
    return this.transition(id, 'terminado', actor, reason)
  }

  private async transition(id: string, target: AgreementStatus, actor: AgreementActor, reason?: string): Promise<AgreementResponseDto> {
    this.assertTenant(actor)
    let before: AgreementStatus = 'borrador'
    await this.dataSource.transaction(async manager => {
      const agreement = await manager.findOne(Agreement, {
        where: { id, tenantId: actor.tenantId },
        lock: { mode: 'pessimistic_write' }
      })
      if (!agreement) throw new NotFoundException('Agreement not found')
      before = agreement.status
      if (!AGREEMENT_TRANSITIONS[agreement.status].includes(target)) {
        throw new ConflictException(`Invalid transition from '${agreement.status}' to '${target}'`)
      }
      if (target === 'vigente') {
        if (agreement.validTo < todayIso()) throw new ConflictException('Agreement validity already ended')
        const payer = await manager.findOne(Payer, { where: { id: agreement.payerId, tenantId: actor.tenantId } })
        if (!payer || payer.status !== 'active') throw new ConflictException('Payer is not active')
        await this.assertNoOverlap(manager, agreement)
      }
      agreement.status = target
      agreement.statusReason = reason ?? null
      agreement.statusChangedAt = new Date()
      agreement.updatedBy = actor.userId
      await manager.save(Agreement, agreement)
      await this.audit('STATE_CHANGE', id, actor, { from: before, to: target, reason: reason ?? null }, manager)
    })
    return this.findById(id, actor, false)
  }

  // ── Tarifas pactadas ─────────────────────────────────────────────────────

  async listTariffs(id: string, actor: AgreementActor): Promise<AgreementTariffResponseDto[]> {
    this.assertTenant(actor)
    await this.getOrFail(id, actor.tenantId)
    const rows = await this.tariffRepository.find({ where: { agreementId: id, tenantId: actor.tenantId }, order: { serviceCode: 'ASC' } })
    return rows.map(mapTariffToDto)
  }

  /** Carga en lote: inserta/actualiza por código de servicio; con replace elimina las no incluidas. */
  async upsertTariffs(id: string, dto: UpsertAgreementTariffsRequestDto, actor: AgreementActor): Promise<AgreementTariffResponseDto[]> {
    this.assertTenant(actor)
    const agreement = await this.getOrFail(id, actor.tenantId)
    if (!AGREEMENT_EDITABLE_STATUSES.includes(agreement.status))
      throw new ConflictException(`Agreement in status '${agreement.status}' cannot be edited`)

    const lines = dto.lines.map(line => this.normalizeLine(line))
    const codes = lines.map(l => l.serviceCode)
    if (new Set(codes).size !== codes.length) throw new BadRequestException('Duplicated serviceCode in lines')

    await this.dataSource.transaction(async manager => {
      if (dto.replace) await manager.delete(AgreementTariff, { agreementId: id, tenantId: actor.tenantId })
      const existing = dto.replace
        ? []
        : await manager.find(AgreementTariff, { where: { agreementId: id, tenantId: actor.tenantId, serviceCode: In(codes) } })
      const byCode = new Map(existing.map(t => [t.serviceCode, t]))
      const entities = lines.map(line => {
        const current = byCode.get(line.serviceCode)
        return current ? Object.assign(current, line) : manager.create(AgreementTariff, { ...line, tenantId: actor.tenantId, agreementId: id })
      })
      await manager.save(AgreementTariff, entities, { chunk: 500 })
      await this.audit('UPDATE', id, actor, { tariffs: lines.length, replace: !!dto.replace }, manager)
    })
    return this.listTariffs(id, actor)
  }

  async removeTariff(id: string, tariffId: string, actor: AgreementActor): Promise<void> {
    this.assertTenant(actor)
    const agreement = await this.getOrFail(id, actor.tenantId)
    if (!AGREEMENT_EDITABLE_STATUSES.includes(agreement.status))
      throw new ConflictException(`Agreement in status '${agreement.status}' cannot be edited`)
    await this.dataSource.transaction(async manager => {
      const result = await manager.withRepository(this.tariffRepository).delete({ id: tariffId, agreementId: id, tenantId: actor.tenantId })
      if (!result.affected) throw new NotFoundException('Tariff not found')
      await this.audit('UPDATE', id, actor, { removedTariffId: tariffId }, manager)
    })
  }

  // ── Cotizador (consumido por facturación) ────────────────────────────────

  /**
   * Busca el convenio vigente aplicable (pagador, fecha, sede) y devuelve el precio:
   * tarifa pactada si existe la línea; si no, manual base + ajuste para que facturación calcule.
   */
  async quote(params: AgreementQuoteParams, tenantId: string): Promise<AgreementQuoteResponseDto> {
    const date = params.date?.slice(0, 10) ?? todayIso()
    const serviceCode = params.serviceCode.trim()
    const base: AgreementQuoteResponseDto = {
      found: false,
      agreementId: null,
      agreementCode: null,
      modality: null,
      serviceCode,
      date,
      basis: null,
      price: null,
      manual: null,
      manualPercent: null,
      manualAdjustmentPercent: null,
      tariffLineFound: false,
      tariffId: null,
      description: null,
      requiresAuthorization: false,
      maxQuantity: null,
      serviceType: null,
      message: null
    }

    const qb = this.agreementRepository
      .createQueryBuilder('agreement')
      .leftJoinAndSelect('agreement.facilities', 'facility')
      .where('agreement.tenantId = :tenantId', { tenantId })
      .andWhere('agreement.payerId = :payerId', { payerId: params.payerId })
      .andWhere(`agreement.status = 'vigente'`)
      .andWhere('agreement.validFrom <= :date AND agreement.validTo >= :date', { date })
    if (params.facilityId) {
      qb.andWhere(
        `(NOT EXISTS (SELECT 1 FROM "agreement_facilities" af WHERE af."agreement_id" = agreement.id)
          OR EXISTS (SELECT 1 FROM "agreement_facilities" af WHERE af."agreement_id" = agreement.id AND af."facility_id" = :facilityId))`,
        { facilityId: params.facilityId }
      )
    }
    const candidates = await qb.orderBy('agreement.validFrom', 'DESC').getMany()
    if (!candidates.length) return { ...base, message: 'No active agreement for payer, date and facility' }

    const tariffs = await this.tariffRepository.find({
      where: { tenantId, serviceCode, agreementId: In(candidates.map(c => c.id)) }
    })
    const tariffByAgreement = new Map(tariffs.map(t => [t.agreementId, t]))
    // Prioridad: convenio con línea pactada; luego específico de sede sobre general
    const ranked = [...candidates].sort((a, b) => {
      const byLine = Number(tariffByAgreement.has(b.id)) - Number(tariffByAgreement.has(a.id))
      if (byLine) return byLine
      return Number((b.facilities?.length ?? 0) > 0) - Number((a.facilities?.length ?? 0) > 0)
    })
    const agreement = ranked[0]
    const tariff = tariffByAgreement.get(agreement.id)
    const common = {
      ...base,
      found: true,
      agreementId: agreement.id,
      agreementCode: agreement.code,
      modality: agreement.modality,
      manual: agreement.baseManual,
      manualAdjustmentPercent: agreement.manualAdjustmentPercent
    }

    if (tariff && tariff.agreedValue !== null) {
      return {
        ...common,
        basis: 'agreed',
        price: tariff.agreedValue,
        manual: null,
        manualAdjustmentPercent: null,
        tariffLineFound: true,
        tariffId: tariff.id,
        description: tariff.description,
        requiresAuthorization: agreement.requiresPriorAuthorization || tariff.requiresAuthorization,
        maxQuantity: tariff.maxQuantity,
        serviceType: tariff.serviceType
      }
    }
    if (tariff) {
      return {
        ...common,
        basis: 'manual',
        manualPercent: tariff.manualPercent,
        manualAdjustmentPercent: null,
        tariffLineFound: true,
        tariffId: tariff.id,
        description: tariff.description,
        requiresAuthorization: agreement.requiresPriorAuthorization || tariff.requiresAuthorization,
        maxQuantity: tariff.maxQuantity,
        serviceType: tariff.serviceType,
        message: 'Apply manualPercent over the base manual value'
      }
    }
    return {
      ...common,
      basis: 'manual',
      requiresAuthorization: agreement.requiresPriorAuthorization,
      message: 'No agreed tariff line; apply base manual with manualAdjustmentPercent'
    }
  }

  // ── Alertas ──────────────────────────────────────────────────────────────

  async expiring(days: number | undefined, actor: AgreementActor): Promise<AgreementExpiringResponseDto[]> {
    this.assertTenant(actor)
    const today = todayIso()
    const limitDate = new Date()
    limitDate.setDate(limitDate.getDate() + (days ?? AGREEMENT_EXPIRING_DEFAULT_DAYS))
    const rows = await this.agreementRepository
      .createQueryBuilder('agreement')
      .leftJoinAndSelect('agreement.payer', 'payer')
      .leftJoinAndSelect('agreement.facilities', 'facility')
      .where('agreement.tenantId = :tenantId', { tenantId: actor.tenantId })
      .andWhere(`agreement.status = 'vigente'`)
      .andWhere('agreement.validTo >= :today AND agreement.validTo <= :limit', { today, limit: todayIso(limitDate) })
      .orderBy('agreement.validTo', 'ASC')
      .getMany()
    const todayMs = Date.parse(`${today}T00:00:00Z`)
    return rows.map(agreement => ({
      agreement: mapAgreementToDto(agreement),
      daysToExpire: Math.round((Date.parse(`${agreement.validTo}T00:00:00Z`) - todayMs) / 86_400_000)
    }))
  }

  /**
   * Consumo frente al techo. PENDIENTE: integrar con facturación (sumar facturas radicadas del convenio);
   * mientras tanto se calcula con el valor facturado que recibe el método.
   */
  async consumption(id: string, actor: AgreementActor, billedValue?: number): Promise<AgreementConsumptionResponseDto> {
    this.assertTenant(actor)
    const agreement = await this.getOrFail(id, actor.tenantId)
    return this.computeConsumption(agreement, billedValue ?? null)
  }

  computeConsumption(agreement: Pick<Agreement, 'id' | 'ceilingValue'>, consumed: number | null): AgreementConsumptionResponseDto {
    const ceiling = agreement.ceilingValue
    const result: AgreementConsumptionResponseDto = {
      agreementId: agreement.id,
      ceilingValue: ceiling,
      consumedValue: consumed,
      remainingValue: null,
      consumedPercent: null,
      alert: 'unknown',
      pendingIntegration: true
    }
    if (ceiling === null) return { ...result, alert: 'no_ceiling' }
    if (consumed === null) return result
    const percent = ceiling > 0 ? Math.round((consumed / ceiling) * 10000) / 100 : 100
    return {
      ...result,
      remainingValue: Math.round((ceiling - consumed) * 100) / 100,
      consumedPercent: percent,
      alert: percent >= 100 ? 'exceeded' : percent >= CONSUMPTION_WARNING_PERCENT ? 'warning' : 'ok'
    }
  }

  // ── Validaciones ─────────────────────────────────────────────────────────

  /** No puede haber dos vigentes del mismo pagador y modalidad con vigencias solapadas. */
  private async assertNoOverlap(manager: EntityManager, agreement: Agreement): Promise<void> {
    // Serializa por (tenant, pagador, modalidad) para evitar carreras
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`agreement:${agreement.tenantId}:${agreement.payerId}:${agreement.modality}`])
    const overlap = await manager
      .createQueryBuilder(Agreement, 'a')
      .where('a.tenantId = :tenantId', { tenantId: agreement.tenantId })
      .andWhere('a.payerId = :payerId', { payerId: agreement.payerId })
      .andWhere('a.modality = :modality', { modality: agreement.modality })
      .andWhere(`a.status = 'vigente'`)
      .andWhere('a.id <> :id', { id: agreement.id })
      .andWhere('a.validFrom <= :validTo AND a.validTo >= :validFrom', { validFrom: agreement.validFrom, validTo: agreement.validTo })
      .getOne()
    if (overlap) throw new ConflictException(`Overlaps active agreement '${overlap.code}' for the same payer and modality`)
  }

  private normalizeLine(line: AgreementTariffLineRequestDto): Partial<AgreementTariff> {
    const hasValue = line.agreedValue !== undefined && line.agreedValue !== null
    const hasPercent = line.manualPercent !== undefined && line.manualPercent !== null
    if (hasValue === hasPercent) throw new BadRequestException(`Line ${line.serviceCode}: provide either agreedValue or manualPercent`)
    return {
      serviceCode: line.serviceCode.trim(),
      codeSystem: line.codeSystem,
      description: line.description.trim(),
      serviceType: line.serviceType,
      agreedValue: hasValue ? line.agreedValue : null,
      manualPercent: hasPercent ? line.manualPercent : null,
      requiresAuthorization: line.requiresAuthorization ?? false,
      maxQuantity: line.maxQuantity ?? null
    }
  }

  private assertDates(validFrom: string, validTo: string): void {
    if (validTo.slice(0, 10) < validFrom.slice(0, 10)) throw new BadRequestException('validTo must be on or after validFrom')
  }

  private async assertPayer(payerId: string, tenantId: string): Promise<void> {
    const payer = await this.payerRepository.findOne({ where: { id: payerId, tenantId } })
    if (!payer) throw new BadRequestException('Payer not found')
    if (payer.status !== 'active') throw new BadRequestException('Payer is not active')
  }

  private async resolveFacilities(ids: string[], tenantId: string): Promise<Facility[]> {
    if (!ids.length) return []
    const facilities = await this.facilityRepository.find({ where: { id: In(ids), tenantId } })
    if (facilities.length !== ids.length) throw new BadRequestException('One or more facilities not found')
    return facilities
  }

  private async assertCodeAvailable(code: string, tenantId: string): Promise<void> {
    const exists = await this.agreementRepository.exists({ where: { tenantId, code: code.trim() } })
    if (exists) throw new ConflictException('Agreement code already exists')
  }

  private async getOrFail(id: string, tenantId: string, withFacilities = false): Promise<Agreement> {
    const agreement = await this.agreementRepository.findOne({ where: { id, tenantId }, relations: withFacilities ? { facilities: true } : {} })
    if (!agreement) throw new NotFoundException('Agreement not found')
    return agreement
  }

  private assertTenant(actor: AgreementActor): void {
    if (!actor.tenantId) throw new ForbiddenException('A tenant context is required')
  }

  /** Con `manager`, el registro va en la misma transacción que el cambio (obligatorio en escrituras). */
  private async audit(
    action: 'CREATE' | 'UPDATE' | 'READ' | 'STATE_CHANGE',
    id: string,
    actor: AgreementActor,
    summary?: Record<string, unknown>,
    manager?: EntityManager
  ) {
    await this.auditService.record(
      {
        action,
        resourceType: 'agreement',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: summary ?? null
      },
      manager
    )
  }
}
