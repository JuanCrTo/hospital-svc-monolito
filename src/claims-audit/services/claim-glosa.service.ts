import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Not, In, Repository } from 'typeorm'
import { assertDifferentActor } from 'src/common/utils/separation-of-duties.util'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { addBusinessDays, parseIsoDate, toIsoDate } from 'src/common/utils/date.util'
import { InvoiceLine } from 'src/billing/model/invoice-line.entity'
import {
  GLOSA_TRANSITIONS,
  GLOSABLE_FILING_STATUSES,
  GlosaEventType,
  GlosaStatus,
  NON_COUNTING_GLOSA_STATUSES,
  PROVIDER_RESPONSE_DEADLINE_BUSINESS_DAYS
} from '../constants/claims-audit.constants'
import {
  CloseGlosaRequestDto,
  ConciliateGlosaRequestDto,
  CreateGlosaRequestDto,
  ResolveGlosaRequestDto,
  RespondGlosaRequestDto
} from '../dto/request/claim-glosa-request.dto'
import { GlosaResponseDto } from '../dto/response/claim-glosa-response.dto'
import { ClaimsActor, GlosaFilters } from '../interfaces/claims-audit.interface'
import { mapGlosaToDto } from '../mapper/claims-audit-response.mapper'
import { ClaimFiling } from '../model/claim-filing.entity'
import { ClaimFilingInvoice } from '../model/claim-filing-invoice.entity'
import { ClaimGlosa } from '../model/claim-glosa.entity'
import { ClaimGlosaEvent } from '../model/claim-glosa-event.entity'
import { fromCents, toCents } from '../utils/money.util'

interface EventInput {
  eventType: GlosaEventType
  fromStatus: GlosaStatus | null
  amount?: number | null
  notes?: string | null
  data?: Record<string, unknown> | null
}

@Injectable()
export class ClaimGlosaService {
  constructor(
    @InjectRepository(ClaimGlosa)
    private readonly glosaRepository: Repository<ClaimGlosa>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  /** Registra la glosa del pagador contra una factura (o línea) de la radicación. */
  async create(filingId: string, dto: CreateGlosaRequestDto, actor: ClaimsActor): Promise<GlosaResponseDto> {
    if (Number(dto.specificCode[0]) !== dto.conceptCode) throw new BadRequestException('specificCode must start with conceptCode')
    const today = new Date()
    const notified = dto.notifiedAt ? parseIsoDate(dto.notifiedAt, 'notifiedAt') : today
    if (toIsoDate(notified) > toIsoDate(today)) throw new BadRequestException('notifiedAt cannot be in the future')

    const saved = await this.auditService.audited(
      async manager => {
        const filing = await manager
          .getRepository(ClaimFiling)
          .findOne({ where: { id: filingId, tenantId: actor.tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!filing) throw new NotFoundException('Claim filing not found')
        if (!GLOSABLE_FILING_STATUSES.includes(filing.status))
          throw new ConflictException(`Claim filing in status ${filing.status} cannot receive glosas`)
        if (filing.filingDate && toIsoDate(notified) < filing.filingDate) throw new BadRequestException('notifiedAt cannot be before the filing date')

        const item = await manager.getRepository(ClaimFilingInvoice).findOne({
          where: { filingId: filing.id, invoiceId: dto.invoiceId, tenantId: actor.tenantId, active: true }
        })
        if (!item) throw new BadRequestException('Invoice is not part of the filing')

        // Tope: la glosa no supera la factura/línea y la suma de glosas vigentes no supera el total
        const amountCents = toCents(dto.amount)
        let limitCents = toCents(item.amount)
        if (dto.invoiceLineId) {
          const line = await manager
            .getRepository(InvoiceLine)
            .findOne({ where: { id: dto.invoiceLineId, invoiceId: item.invoiceId, tenantId: actor.tenantId } })
          if (!line) throw new BadRequestException('Invoice line not found in the invoice')
          limitCents = toCents(line.total)
        }
        if (amountCents > limitCents) throw new BadRequestException('Glosa amount exceeds the invoice/line value')
        const current = await this.sumCounting(manager, actor.tenantId, item.invoiceId, filing.id)
        if (current + amountCents > toCents(item.amount)) throw new ConflictException('Sum of active glosas exceeds the invoice total')

        const repository = manager.getRepository(ClaimGlosa)
        const glosa = await repository.save(
          repository.create({
            tenantId: actor.tenantId,
            filingId: filing.id,
            filingInvoiceId: item.id,
            invoiceId: item.invoiceId,
            invoiceLineId: dto.invoiceLineId ?? null,
            conceptCode: dto.conceptCode,
            specificCode: dto.specificCode,
            amount: fromCents(amountCents),
            payerObservation: dto.payerObservation,
            status: 'abierta',
            notifiedAt: toIsoDate(notified),
            responseDeadline: toIsoDate(addBusinessDays(notified, PROVIDER_RESPONSE_DEADLINE_BUSINESS_DAYS)),
            extemporaneous: !!filing.glosaDeadline && toIsoDate(notified) > filing.glosaDeadline,
            createdBy: actor.userId
          })
        )
        await this.addEvent(manager, glosa, actor, { eventType: 'created', fromStatus: null, amount: glosa.amount, notes: dto.payerObservation })

        // La primera glosa pasa la radicación a 'glosada'
        if (filing.status !== 'glosada') {
          await manager.getRepository(ClaimFiling).update({ id: filing.id, tenantId: actor.tenantId }, { status: 'glosada' })
        }
        return glosa
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'claim_glosa',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: {
          filingId,
          invoiceId: saved.invoiceId,
          specificCode: saved.specificCode,
          amount: saved.amount,
          extemporaneous: saved.extemporaneous
        }
      })
    )
    return this.findById(saved.id, actor, false)
  }

  async list(filters: GlosaFilters, actor: ClaimsActor): Promise<GlosaResponseDto[]> {
    const query = this.glosaRepository.createQueryBuilder('glosa').where('glosa.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (filters.filingId) query.andWhere('glosa.filing_id = :filingId', { filingId: filters.filingId })
    if (filters.invoiceId) query.andWhere('glosa.invoice_id = :invoiceId', { invoiceId: filters.invoiceId })
    if (filters.status) query.andWhere('glosa.status = :status', { status: filters.status })
    if (filters.conceptCode) query.andWhere('glosa.concept_code = :conceptCode', { conceptCode: filters.conceptCode })
    if (filters.overdue) query.andWhere(`glosa.status = 'abierta' AND glosa.response_deadline < CURRENT_DATE`)
    const items = await query.orderBy('glosa.response_deadline', 'ASC').addOrderBy('glosa.created_at', 'ASC').getMany()

    await this.auditService.record({
      action: 'READ',
      resourceType: 'claim_glosa',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { filters: { ...filters }, count: items.length }
    })
    const now = new Date()
    return items.map(item => mapGlosaToDto(item, now))
  }

  async findById(id: string, actor: ClaimsActor, audit = true): Promise<GlosaResponseDto> {
    const glosa = await this.glosaRepository.findOne({ where: { id, tenantId: actor.tenantId }, relations: { events: true } })
    if (!glosa) throw new NotFoundException('Glosa not found')
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'claim_glosa',
        resourceId: glosa.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId
      })
    }
    return mapGlosaToDto(glosa)
  }

  /** Respuesta del prestador: aceptado + no aceptado = glosado, coherente con el código. */
  async respond(id: string, dto: RespondGlosaRequestDto, actor: ClaimsActor): Promise<GlosaResponseDto> {
    const [invoice]: Array<{ created_by: string }> = await this.dataSource.query(
      'SELECT i."created_by" FROM "claim_glosas" g JOIN "invoices" i ON i."id" = g."invoice_id" WHERE g."id" = $1 AND g."tenant_id" = $2',
      [id, actor.tenantId]
    )
    assertDifferentActor(invoice?.created_by, actor.userId, 'whoever issued the invoice cannot answer its glosas')
    return this.mutate(id, actor, 'respondida', glosa => {
      const total = toCents(glosa.amount)
      const accepted = toCents(dto.acceptedAmount)
      const rejected = toCents(dto.rejectedAmount)
      if (accepted + rejected !== total) throw new BadRequestException('acceptedAmount + rejectedAmount must equal the glosa amount')
      if (dto.responseCode === '996' && accepted !== 0) throw new BadRequestException('Response 996 requires acceptedAmount = 0')
      if (dto.responseCode === '998' && accepted !== total) throw new BadRequestException('Response 998 requires acceptedAmount = glosa amount')
      if (dto.responseCode === '997' && (accepted === 0 || accepted === total)) {
        throw new BadRequestException('Response 997 requires a partial acceptedAmount')
      }
      glosa.responseCode = dto.responseCode
      glosa.acceptedAmount = fromCents(accepted)
      glosa.rejectedAmount = fromCents(rejected)
      glosa.responseJustification = dto.justification
      glosa.responseSupports = dto.supports ?? null
      glosa.respondedAt = new Date()
      glosa.respondedBy = actor.userId
      return {
        eventType: 'responded',
        amount: glosa.acceptedAmount,
        notes: dto.justification,
        data: { responseCode: dto.responseCode, acceptedAmount: glosa.acceptedAmount, rejectedAmount: glosa.rejectedAmount }
      }
    })
  }

  /** Decisión del pagador sobre la respuesta (levanta, ratifica o registra aceptación). */
  async resolve(id: string, dto: ResolveGlosaRequestDto, actor: ClaimsActor): Promise<GlosaResponseDto> {
    return this.mutate(id, actor, dto.decision, glosa => {
      if (dto.decision === 'aceptada_total' && glosa.responseCode !== '998') throw new ConflictException('aceptada_total requires response 998')
      if (dto.decision === 'aceptada_parcial' && glosa.responseCode !== '997') throw new ConflictException('aceptada_parcial requires response 997')
      if (dto.decision === 'levantada' && glosa.responseCode === '998') throw new ConflictException('A fully accepted glosa cannot be lifted')
      glosa.decisionNotes = dto.notes ?? null
      glosa.decidedAt = new Date()
      glosa.decidedBy = actor.userId
      return { eventType: 'resolved', notes: dto.notes ?? null, data: { decision: dto.decision } }
    })
  }

  /** Conciliación: valor reconocido al prestador + valor aceptado = glosado. */
  async conciliate(id: string, dto: ConciliateGlosaRequestDto, actor: ClaimsActor): Promise<GlosaResponseDto> {
    return this.mutate(id, actor, 'conciliada', glosa => {
      const recognized = toCents(dto.recognizedAmount)
      const accepted = toCents(dto.acceptedAmount)
      if (recognized + accepted !== toCents(glosa.amount))
        throw new BadRequestException('recognizedAmount + acceptedAmount must equal the glosa amount')
      glosa.conciliationRecognizedAmount = fromCents(recognized)
      glosa.conciliationAcceptedAmount = fromCents(accepted)
      glosa.conciliationMinutes = dto.minutes
      glosa.conciliatedAt = new Date()
      glosa.conciliatedBy = actor.userId
      return {
        eventType: 'conciliated',
        amount: glosa.conciliationRecognizedAmount,
        notes: dto.minutes,
        data: { recognizedAmount: glosa.conciliationRecognizedAmount, acceptedAmount: glosa.conciliationAcceptedAmount }
      }
    })
  }

  async close(id: string, dto: CloseGlosaRequestDto, actor: ClaimsActor): Promise<GlosaResponseDto> {
    return this.mutate(id, actor, 'cerrada', glosa => {
      glosa.closedAt = new Date()
      return { eventType: 'closed', notes: dto.notes ?? null }
    })
  }

  // ── Auxiliares ─────────────────────────────────────────────────────────

  /** Bloquea la glosa, valida la transición, aplica cambios y registra el evento. */
  private async mutate(
    id: string,
    actor: ClaimsActor,
    next: GlosaStatus,
    apply: (glosa: ClaimGlosa) => Omit<EventInput, 'fromStatus'>
  ): Promise<GlosaResponseDto> {
    await this.auditService.audited(
      async manager => {
        const repository = manager.getRepository(ClaimGlosa)
        const locked = await repository.findOne({ where: { id, tenantId: actor.tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!locked) throw new NotFoundException('Glosa not found')
        const from = locked.status
        if (!GLOSA_TRANSITIONS[from].includes(next)) throw new ConflictException(`Invalid glosa transition from ${from} to ${next}`)
        const event = apply(locked)
        locked.status = next
        await repository.save(locked)
        await this.addEvent(manager, locked, actor, { ...event, fromStatus: from })
        return { glosa: locked, before: from }
      },
      ({ glosa, before }) => ({
        action: 'STATE_CHANGE',
        resourceType: 'claim_glosa',
        resourceId: glosa.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: before },
        afterSummary: { status: glosa.status }
      })
    )
    return this.findById(id, actor, false)
  }

  private async addEvent(manager: EntityManager, glosa: ClaimGlosa, actor: ClaimsActor, input: EventInput): Promise<void> {
    await manager.getRepository(ClaimGlosaEvent).insert({
      tenantId: glosa.tenantId,
      glosaId: glosa.id,
      eventType: input.eventType,
      fromStatus: input.fromStatus,
      toStatus: glosa.status,
      amount: input.amount ?? null,
      notes: input.notes ?? null,
      data: input.data ?? null,
      actorId: actor.userId
    })
  }

  /** Suma en centavos de glosas vigentes de la factura dentro de la radicación. */
  private async sumCounting(manager: EntityManager, tenantId: string, invoiceId: string, filingId: string): Promise<number> {
    const glosas = await manager.getRepository(ClaimGlosa).find({
      where: { tenantId, invoiceId, filingId, status: Not(In(NON_COUNTING_GLOSA_STATUSES)) },
      select: { id: true, amount: true }
    })
    return glosas.reduce((sum, glosa) => sum + toCents(glosa.amount), 0)
  }
}
