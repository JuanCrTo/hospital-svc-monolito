import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateCollectionActionRequestDto } from '../dto/request/create-collection-action-request.dto'
import { CollectionActionQueryRequestDto, CollectionAgendaQueryRequestDto } from '../dto/request/collection-action-query-request.dto'
import { CollectionActionPageResponseDto, CollectionActionResponseDto } from '../dto/response/collection-action-response.dto'
import { ReceivableActor } from '../interfaces/receivable.interface'
import { mapCollectionActionToDto } from '../mapper/receivable-response.mapper'
import { CollectionAction } from '../model/collection-action.entity'
import { PaymentAgreement } from '../model/payment-agreement.entity'
import { addPeriod, todayIso } from '../utils/installment.util'
import { ReceivableAgingService } from './receivable-aging.service'

/** Gestiones de cobro (append-only) y agenda de próximos contactos. */
@Injectable()
export class CollectionActionService {
  constructor(
    @InjectRepository(CollectionAction)
    private readonly actionRepository: Repository<CollectionAction>,
    @InjectRepository(PaymentAgreement)
    private readonly agreementRepository: Repository<PaymentAgreement>,
    private readonly agingService: ReceivableAgingService,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateCollectionActionRequestDto, actor: ReceivableActor): Promise<CollectionActionResponseDto> {
    await this.agingService.debtorIdentity(actor.tenantId, dto.debtorType, dto.debtorId)
    if (dto.invoiceId) {
      const owner = await this.agingService.invoiceDebtor(actor.tenantId, dto.invoiceId)
      if (owner.debtorType !== dto.debtorType || owner.debtorId !== dto.debtorId) {
        throw new BadRequestException('Invoice does not belong to the debtor')
      }
    }
    if (dto.agreementId) {
      const agreement = await this.agreementRepository.findOne({ where: { id: dto.agreementId, tenantId: actor.tenantId } })
      if (!agreement) throw new NotFoundException('Payment agreement not found')
      const agreementDebtor = agreement.debtorType === 'payer' ? agreement.payerId : agreement.patientId
      if (agreement.debtorType !== dto.debtorType || agreementDebtor !== dto.debtorId) {
        throw new BadRequestException('Payment agreement does not belong to the debtor')
      }
    }
    const performedAt = dto.performedAt ? new Date(dto.performedAt) : new Date()
    if (performedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('performedAt cannot be in the future')
    if (dto.nextContactDate && dto.nextContactDate.slice(0, 10) < performedAt.toISOString().slice(0, 10)) {
      throw new BadRequestException('nextContactDate must be on or after the action date')
    }

    const saved = await this.auditService.audited(
      manager =>
        manager.withRepository(this.actionRepository).save(
          this.actionRepository.create({
            tenantId: actor.tenantId,
            debtorType: dto.debtorType,
            payerId: dto.debtorType === 'payer' ? dto.debtorId : null,
            patientId: dto.debtorType === 'patient' ? dto.debtorId : null,
            invoiceId: dto.invoiceId ?? null,
            agreementId: dto.agreementId ?? null,
            type: dto.type,
            result: dto.result,
            notes: dto.notes.trim(),
            contactName: dto.contactName?.trim() || null,
            performedAt,
            nextContactDate: dto.nextContactDate?.slice(0, 10) ?? null,
            responsibleUserId: dto.responsibleUserId ?? actor.userId,
            createdBy: actor.userId
          })
        ),
      saved => ({
        action: 'CREATE',
        resourceType: 'collection_action',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { debtorType: saved.debtorType, debtorId: dto.debtorId, type: saved.type, result: saved.result, invoiceId: saved.invoiceId }
      })
    )
    return mapCollectionActionToDto(saved)
  }

  async list(query: CollectionActionQueryRequestDto, actor: ReceivableActor): Promise<CollectionActionPageResponseDto> {
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const qb = this.actionRepository.createQueryBuilder('action').where('action.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (query.debtorType) qb.andWhere('action.debtor_type = :debtorType', { debtorType: query.debtorType })
    if (query.debtorId) qb.andWhere('(action.payer_id = :debtorId OR action.patient_id = :debtorId)', { debtorId: query.debtorId })
    if (query.invoiceId) qb.andWhere('action.invoice_id = :invoiceId', { invoiceId: query.invoiceId })
    if (query.responsibleUserId) qb.andWhere('action.responsible_user_id = :responsible', { responsible: query.responsibleUserId })
    if (query.type) qb.andWhere('action.type = :type', { type: query.type })
    if (query.from) qb.andWhere('action.performed_at >= :from', { from: query.from })
    if (query.to) qb.andWhere('action.performed_at <= :to', { to: query.to })
    const [items, total] = await qb
      .orderBy('action.performedAt', 'DESC')
      .addOrderBy('action.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount()
    return { items: items.map(mapCollectionActionToDto), total, page, limit }
  }

  /** Última gestión por deudor con próximo contacto en el rango (incluye atrasados si no hay "from"). */
  async agenda(query: CollectionAgendaQueryRequestDto, actor: ReceivableActor): Promise<CollectionActionResponseDto[]> {
    const params: unknown[] = [actor.tenantId, query.to?.slice(0, 10) ?? addPeriod(todayIso(), 'weekly', 1)]
    const conditions: string[] = []
    if (query.from) conditions.push(`last."next_contact_date" >= $${params.push(query.from.slice(0, 10))}::date`)
    if (query.responsibleUserId) conditions.push(`last."responsible_user_id" = $${params.push(query.responsibleUserId)}`)
    const rows: Array<{ id: string }> = await this.actionRepository.query(
      `SELECT last."id"
         FROM (
           SELECT DISTINCT ON (ca."debtor_type", COALESCE(ca."payer_id", ca."patient_id")) ca.*
             FROM "collection_actions" ca
            WHERE ca."tenant_id" = $1
            ORDER BY ca."debtor_type", COALESCE(ca."payer_id", ca."patient_id"), ca."performed_at" DESC, ca."created_at" DESC
         ) last
        WHERE last."next_contact_date" IS NOT NULL AND last."next_contact_date" <= $2::date
          ${conditions.map(c => `AND ${c}`).join(' ')}
        ORDER BY last."next_contact_date" ASC`,
      params
    )
    if (!rows.length) return []
    const actions = await this.actionRepository
      .createQueryBuilder('action')
      .where('action.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('action.id IN (:...ids)', { ids: rows.map(r => r.id) })
      .orderBy('action.next_contact_date', 'ASC')
      .getMany()
    return actions.map(mapCollectionActionToDto)
  }
}
