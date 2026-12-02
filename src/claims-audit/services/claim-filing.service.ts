import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { addBusinessDays, parseIsoDate, toIsoDate } from 'src/common/utils/date.util'
import { Invoice } from 'src/billing/model/invoice.entity'
import { Payer } from 'src/payer/model/payer.entity'
import {
  CLAIM_FILING_NUMBER_PADDING,
  CLAIM_FILING_NUMBER_PREFIX,
  CLAIM_FILING_SEQUENCE_SCOPE,
  CLAIM_FILING_TRANSITIONS,
  CLAIMS_DEFAULT_PAGE_SIZE,
  ClaimFilingStatus,
  FILEABLE_INVOICE_STATUSES,
  PAYER_GLOSA_DEADLINE_BUSINESS_DAYS,
  PENDING_GLOSA_STATUSES
} from '../constants/claims-audit.constants'
import {
  AddFilingInvoicesRequestDto,
  CreateClaimFilingRequestDto,
  FileClaimFilingRequestDto,
  ReturnClaimFilingRequestDto
} from '../dto/request/claim-filing-request.dto'
import { ClaimFilingPageResponseDto, ClaimFilingResponseDto, PrecheckResponseDto } from '../dto/response/claim-filing-response.dto'
import { ClaimFilingFilters, ClaimsActor, PrecheckFinding } from '../interfaces/claims-audit.interface'
import { mapFilingToDto } from '../mapper/claims-audit-response.mapper'
import { ClaimFiling } from '../model/claim-filing.entity'
import { ClaimFilingInvoice } from '../model/claim-filing-invoice.entity'
import { ClaimGlosa } from '../model/claim-glosa.entity'
import { fromCents, toCents } from '../utils/money.util'

// Mismo patrón UPSERT que referral; SequenceScope no incluye 'claim_filing'
const NEXT_FILING_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

// insurance_coverages.payer_id lo agrega otro módulo; se detecta en tiempo de ejecución
const COVERAGE_PAYER_COLUMN_SQL = `
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'insurance_coverages' AND column_name = 'payer_id'
`

@Injectable()
export class ClaimFilingService {
  private coveragePayerColumn: boolean | null = null

  constructor(
    @InjectRepository(ClaimFiling)
    private readonly filingRepository: Repository<ClaimFiling>,
    @InjectRepository(ClaimGlosa)
    private readonly glosaRepository: Repository<ClaimGlosa>,
    @InjectRepository(Payer)
    private readonly payerRepository: Repository<Payer>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateClaimFilingRequestDto, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const payer = await this.payerRepository.findOne({ where: { id: dto.payerId, tenantId: actor.tenantId } })
    if (!payer) throw new BadRequestException('Payer not found')
    if (payer.status !== 'active') throw new BadRequestException('Payer is not active')

    const saved = await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(ClaimFiling)
        const filing = await repository.save(
          repository.create({
            tenantId: actor.tenantId,
            payerId: payer.id,
            number: await this.nextNumber(manager, actor.tenantId, new Date()),
            status: 'preparada',
            totalAmount: 0,
            notes: dto.notes ?? null,
            createdBy: actor.userId
          })
        )
        await this.attachInvoices(manager, filing, dto.invoiceIds)
        return filing
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'claim_filing',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { number: saved.number, payerId: saved.payerId, invoices: dto.invoiceIds.length }
      })
    )
    return this.findById(saved.id, actor, false)
  }

  async addInvoices(id: string, dto: AddFilingInvoicesRequestDto, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    await this.auditService.audited(
      async manager => {
        const filing = await this.lockPrepared(manager, id, actor)
        await this.attachInvoices(manager, filing, dto.invoiceIds)
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'claim_filing',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { addedInvoiceIds: dto.invoiceIds }
      })
    )
    return this.findById(id, actor, false)
  }

  async removeInvoice(id: string, invoiceId: string, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    await this.auditService.audited(
      async manager => {
        const filing = await this.lockPrepared(manager, id, actor)
        const result = await manager.getRepository(ClaimFilingInvoice).delete({ filingId: filing.id, invoiceId, tenantId: actor.tenantId })
        if (!result.affected) throw new NotFoundException('Invoice is not part of the filing')
        await this.recalculateTotal(manager, filing)
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'claim_filing',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { removedInvoiceId: invoiceId }
      })
    )
    return this.findById(id, actor, false)
  }

  async list(filters: ClaimFilingFilters, actor: ClaimsActor): Promise<ClaimFilingPageResponseDto> {
    const page = filters.page ?? 1
    const limit = filters.limit ?? CLAIMS_DEFAULT_PAGE_SIZE
    const query = this.filingRepository
      .createQueryBuilder('filing')
      .leftJoinAndSelect('filing.payer', 'payer')
      .where('filing.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (filters.status) query.andWhere('filing.status = :status', { status: filters.status })
    if (filters.payerId) query.andWhere('filing.payer_id = :payerId', { payerId: filters.payerId })
    if (filters.from) query.andWhere('filing.created_at >= :from::date', { from: filters.from })
    if (filters.to) query.andWhere(`filing.created_at < (:to::date + INTERVAL '1 day')`, { to: filters.to })
    // Con joins + take/skip el orderBy usa nombres de propiedad
    const [items, total] = await query
      .orderBy('filing.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount()

    await this.auditService.record({
      action: 'READ',
      resourceType: 'claim_filing',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { filters: { ...filters }, count: items.length }
    })
    return { items: items.map(mapFilingToDto), total, page, limit }
  }

  async findById(id: string, actor: ClaimsActor, audit = true): Promise<ClaimFilingResponseDto> {
    const filing = await this.filingRepository.findOne({
      where: { id, tenantId: actor.tenantId },
      relations: { payer: true, invoices: true },
      order: { invoices: { createdAt: 'ASC' } }
    })
    if (!filing) throw new NotFoundException('Claim filing not found')
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'claim_filing',
        resourceId: filing.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId
      })
    }
    return mapFilingToDto(filing)
  }

  /** Lista de verificación previa a radicar (auditoría concurrente mínima). */
  async precheck(id: string, actor: ClaimsActor, audit = true): Promise<PrecheckResponseDto> {
    const filing = await this.getOrFail(id, actor)
    const items = await this.dataSource
      .getRepository(ClaimFilingInvoice)
      .find({ where: { filingId: filing.id, tenantId: actor.tenantId, active: true } })
    const findings: PrecheckFinding[] = []
    if (items.length === 0) findings.push({ severity: 'error', code: 'NO_INVOICES', message: 'La radicación no tiene facturas', invoiceId: null })

    const invoiceIds = items.map(item => item.invoiceId)
    const invoices = invoiceIds.length
      ? await this.dataSource.getRepository(Invoice).find({ where: { id: In(invoiceIds), tenantId: actor.tenantId } })
      : []
    const coveragePayers = await this.coveragePayers(invoices)
    const pendingGlosas = invoiceIds.length
      ? await this.glosaRepository
          .createQueryBuilder('glosa')
          .select('glosa.invoice_id', 'invoiceId')
          .addSelect('COUNT(*)', 'count')
          .where('glosa.tenant_id = :tenantId', { tenantId: actor.tenantId })
          .andWhere('glosa.invoice_id IN (:...invoiceIds)', { invoiceIds })
          .andWhere('glosa.filing_id <> :filingId', { filingId: filing.id })
          .andWhere('glosa.status IN (:...pending)', { pending: PENDING_GLOSA_STATUSES })
          .groupBy('glosa.invoice_id')
          .getRawMany<{ invoiceId: string; count: string }>()
      : []
    const pendingByInvoice = new Set(pendingGlosas.map(row => row.invoiceId))

    for (const item of items) {
      const invoice = invoices.find(candidate => candidate.id === item.invoiceId)
      const label = item.invoiceNumber ?? item.invoiceId
      if (!invoice) {
        findings.push({ severity: 'error', code: 'INVOICE_NOT_FOUND', message: `Factura ${label} no encontrada`, invoiceId: item.invoiceId })
        continue
      }
      if (!FILEABLE_INVOICE_STATUSES.includes(invoice.status) || !invoice.number || !invoice.issuedAt) {
        findings.push({
          severity: 'error',
          code: 'INVOICE_NOT_ISSUED',
          message: `Factura ${label} no está emitida (${invoice.status})`,
          invoiceId: invoice.id
        })
      }
      if (toCents(invoice.total) <= 0) {
        findings.push({ severity: 'error', code: 'INVOICE_ZERO_TOTAL', message: `Factura ${label} tiene total en cero`, invoiceId: invoice.id })
      }
      if (toCents(invoice.total) !== toCents(item.amount)) {
        findings.push({
          severity: 'warning',
          code: 'INVOICE_AMOUNT_CHANGED',
          message: `El total de la factura ${label} cambió desde que se incluyó`,
          invoiceId: invoice.id
        })
      }
      if (!invoice.insuranceCoverageId) {
        findings.push({ severity: 'error', code: 'NO_COVERAGE', message: `Factura ${label} no tiene cobertura asociada`, invoiceId: invoice.id })
      } else if (coveragePayers === null) {
        findings.push({
          severity: 'warning',
          code: 'PAYER_NOT_VERIFIABLE',
          message: `No es posible verificar el pagador de la cobertura de la factura ${label}`,
          invoiceId: invoice.id
        })
      } else {
        const payerId = coveragePayers.get(invoice.insuranceCoverageId) ?? null
        if (!payerId) {
          findings.push({
            severity: 'error',
            code: 'COVERAGE_WITHOUT_PAYER',
            message: `La cobertura de la factura ${label} no tiene pagador`,
            invoiceId: invoice.id
          })
        } else if (payerId !== filing.payerId) {
          findings.push({
            severity: 'error',
            code: 'PAYER_MISMATCH',
            message: `La cobertura de la factura ${label} corresponde a otro pagador`,
            invoiceId: invoice.id
          })
        }
      }
      if (pendingByInvoice.has(invoice.id)) {
        findings.push({
          severity: 'error',
          code: 'PENDING_GLOSAS',
          message: `Factura ${label} tiene glosas previas sin resolver`,
          invoiceId: invoice.id
        })
      }
    }

    const result: PrecheckResponseDto = {
      filingId: filing.id,
      ready: !findings.some(finding => finding.severity === 'error'),
      checkedInvoices: items.length,
      findings
    }
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'claim_filing_precheck',
        resourceId: filing.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { ready: result.ready, findings: findings.length }
      })
    }
    return result
  }

  /** Radica ante el pagador: exige precheck sin errores y calcula el plazo de glosa. */
  async file(id: string, dto: FileClaimFilingRequestDto, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const check = await this.precheck(id, actor, false)
    if (!check.ready) throw new ConflictException({ message: 'Claim filing has blocking precheck findings', findings: check.findings })
    const filing = await this.getOrFail(id, actor)
    const today = new Date()
    const filingDate = dto.filingDate ? parseIsoDate(dto.filingDate, 'filingDate') : today
    if (toIsoDate(filingDate) > toIsoDate(today)) throw new BadRequestException('filingDate cannot be in the future')

    const before = this.transition(filing, 'radicada')
    filing.filingDate = toIsoDate(filingDate)
    filing.payerFilingNumber = dto.payerFilingNumber
    filing.glosaDeadline = toIsoDate(addBusinessDays(filingDate, PAYER_GLOSA_DEADLINE_BUSINESS_DAYS))
    filing.filedBy = actor.userId
    await this.dataSource.transaction(async manager => {
      // El total se congela al radicar
      await this.recalculateTotal(manager, filing)
      await manager.getRepository(ClaimFiling).save(filing)
      await this.audit(filing, before, actor, { payerFilingNumber: filing.payerFilingNumber, glosaDeadline: filing.glosaDeadline }, manager)
    })
    return this.findById(id, actor, false)
  }

  async startAudit(id: string, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const filing = await this.getOrFail(id, actor)
    const before = this.transition(filing, 'en_auditoria')
    filing.auditStartedAt = new Date()
    await this.dataSource.transaction(async manager => {
      await manager.withRepository(this.filingRepository).save(filing)
      await this.audit(filing, before, actor, {}, manager)
    })
    return this.findById(id, actor, false)
  }

  async approve(id: string, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const filing = await this.getOrFail(id, actor)
    const glosas = await this.glosaRepository.count({ where: { filingId: filing.id, tenantId: actor.tenantId } })
    if (glosas > 0) throw new ConflictException('Claim filing has glosas; it cannot be approved without objections')
    const before = this.transition(filing, 'aprobada')
    filing.approvedAt = new Date()
    await this.dataSource.transaction(async manager => {
      await manager.withRepository(this.filingRepository).save(filing)
      await this.audit(filing, before, actor, {}, manager)
    })
    return this.findById(id, actor, false)
  }

  /** Devolución del pagador: libera las facturas para una nueva radicación. */
  async returnFiling(id: string, dto: ReturnClaimFilingRequestDto, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const filing = await this.getOrFail(id, actor)
    const glosas = await this.glosaRepository.count({ where: { filingId: filing.id, tenantId: actor.tenantId } })
    if (glosas > 0) throw new ConflictException('Claim filing with glosas cannot be returned')
    const before = this.transition(filing, 'devuelta')
    filing.returnedAt = new Date()
    filing.returnReason = dto.reason
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(ClaimFiling).save(filing)
      await manager.getRepository(ClaimFilingInvoice).update({ filingId: filing.id, tenantId: actor.tenantId }, { active: false })
      await this.audit(filing, before, actor, { reason: dto.reason }, manager)
    })
    return this.findById(id, actor, false)
  }

  async close(id: string, actor: ClaimsActor): Promise<ClaimFilingResponseDto> {
    const filing = await this.getOrFail(id, actor)
    const pending = await this.glosaRepository.count({
      where: { filingId: filing.id, tenantId: actor.tenantId, status: In(this.unclosedGlosaStatuses()) }
    })
    if (pending > 0) throw new ConflictException(`Claim filing has ${pending} glosa(s) not closed`)
    const before = this.transition(filing, 'cerrada')
    filing.closedAt = new Date()
    await this.dataSource.transaction(async manager => {
      await manager.withRepository(this.filingRepository).save(filing)
      await this.audit(filing, before, actor, {}, manager)
    })
    return this.findById(id, actor, false)
  }

  // ── Auxiliares ─────────────────────────────────────────────────────────

  private unclosedGlosaStatuses(): string[] {
    return ['abierta', 'respondida', 'aceptada_total', 'aceptada_parcial', 'levantada', 'ratificada', 'conciliada']
  }

  private async nextNumber(manager: EntityManager, tenantId: string, now: Date): Promise<string> {
    const period = String(now.getUTCFullYear())
    const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_FILING_NUMBER_SQL, [tenantId, CLAIM_FILING_SEQUENCE_SCOPE, period])
    const value = Number(rows[0].last_value)
    return `${CLAIM_FILING_NUMBER_PREFIX}-${period}-${String(value).padStart(CLAIM_FILING_NUMBER_PADDING, '0')}`
  }

  private async lockPrepared(manager: EntityManager, id: string, actor: ClaimsActor): Promise<ClaimFiling> {
    const filing = await manager.getRepository(ClaimFiling).findOne({ where: { id, tenantId: actor.tenantId }, lock: { mode: 'pessimistic_write' } })
    if (!filing) throw new NotFoundException('Claim filing not found')
    if (filing.status !== 'preparada') throw new ConflictException(`Claim filing in status ${filing.status} cannot change its invoices`)
    return filing
  }

  /** Valida e incluye facturas emitidas que no estén en otra radicación activa. */
  private async attachInvoices(manager: EntityManager, filing: ClaimFiling, invoiceIds: string[]): Promise<void> {
    const invoices = await manager.getRepository(Invoice).find({ where: { id: In(invoiceIds), tenantId: filing.tenantId } })
    if (invoices.length !== invoiceIds.length) throw new BadRequestException('One or more invoices were not found')
    const notIssued = invoices.filter(invoice => !FILEABLE_INVOICE_STATUSES.includes(invoice.status) || !invoice.number)
    if (notIssued.length) throw new BadRequestException(`Invoices not issued: ${notIssued.map(invoice => invoice.number ?? invoice.id).join(', ')}`)
    // Solo se radican cuentas cobradas a ESTE pagador (no facturas del paciente ni de otra EPS).
    const foreign = invoices.filter(invoice => invoice.billTo !== 'payer' || invoice.payerId !== filing.payerId)
    if (foreign.length) {
      throw new BadRequestException(
        `Only accounts billed to this payer can be filed: ${foreign.map(invoice => invoice.number ?? invoice.id).join(', ')}`
      )
    }

    const linkRepository = manager.getRepository(ClaimFilingInvoice)
    const taken = await linkRepository.find({ where: { invoiceId: In(invoiceIds), tenantId: filing.tenantId, active: true } })
    if (taken.length) {
      throw new ConflictException(`Invoices already in an active filing: ${taken.map(item => item.invoiceNumber ?? item.invoiceId).join(', ')}`)
    }
    try {
      await linkRepository.insert(
        invoices.map(invoice => ({
          tenantId: filing.tenantId,
          filingId: filing.id,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          amount: invoice.total,
          active: true
        }))
      )
    } catch (error) {
      // Carrera contra el UNIQUE parcial de factura en radicación activa
      if ((error as { code?: string }).code === '23505') throw new ConflictException('Invoice already in an active filing')
      throw error
    }
    await this.recalculateTotal(manager, filing)
  }

  /** Recalcula el total (centavos) con los valores actuales de las facturas. */
  private async recalculateTotal(manager: EntityManager, filing: ClaimFiling): Promise<void> {
    const linkRepository = manager.getRepository(ClaimFilingInvoice)
    const items = await linkRepository.find({ where: { filingId: filing.id, tenantId: filing.tenantId, active: true } })
    const invoices = items.length
      ? await manager.getRepository(Invoice).find({ where: { id: In(items.map(item => item.invoiceId)), tenantId: filing.tenantId } })
      : []
    let totalCents = 0
    for (const item of items) {
      const invoice = invoices.find(candidate => candidate.id === item.invoiceId)
      const cents = toCents(invoice?.total ?? item.amount)
      totalCents += cents
      if (cents !== toCents(item.amount)) await linkRepository.update({ id: item.id }, { amount: fromCents(cents) })
    }
    filing.totalAmount = fromCents(totalCents)
    await manager.getRepository(ClaimFiling).update({ id: filing.id, tenantId: filing.tenantId }, { totalAmount: filing.totalAmount })
  }

  /** Mapa cobertura → pagador; null si la columna aún no existe. */
  private async coveragePayers(invoices: Invoice[]): Promise<Map<string, string | null> | null> {
    if (this.coveragePayerColumn === null) {
      const rows: unknown[] = await this.dataSource.query(COVERAGE_PAYER_COLUMN_SQL)
      this.coveragePayerColumn = rows.length > 0
    }
    if (!this.coveragePayerColumn) return null
    const coverageIds = [...new Set(invoices.map(invoice => invoice.insuranceCoverageId).filter((value): value is string => !!value))]
    if (!coverageIds.length) return new Map()
    const rows: Array<{ id: string; payer_id: string | null }> = await this.dataSource.query(
      'SELECT "id", "payer_id" FROM "insurance_coverages" WHERE "id" = ANY($1)',
      [coverageIds]
    )
    return new Map(rows.map(row => [row.id, row.payer_id]))
  }

  private async getOrFail(id: string, actor: ClaimsActor): Promise<ClaimFiling> {
    const filing = await this.filingRepository.findOne({ where: { id, tenantId: actor.tenantId } })
    if (!filing) throw new NotFoundException('Claim filing not found')
    return filing
  }

  private transition(filing: ClaimFiling, next: ClaimFilingStatus): ClaimFilingStatus {
    const current = filing.status
    if (!CLAIM_FILING_TRANSITIONS[current].includes(next)) {
      throw new ConflictException(`Invalid claim filing transition from ${current} to ${next}`)
    }
    filing.status = next
    return current
  }

  /** Siempre dentro de la transacción del cambio de estado. */
  private async audit(
    filing: ClaimFiling,
    before: ClaimFilingStatus,
    actor: ClaimsActor,
    extra: Record<string, unknown>,
    manager: EntityManager
  ): Promise<void> {
    await this.auditService.record(
      {
        action: 'STATE_CHANGE',
        resourceType: 'claim_filing',
        resourceId: filing.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: before },
        afterSummary: { status: filing.status, ...extra }
      },
      manager
    )
  }
}
