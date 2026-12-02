import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { Payment } from 'src/billing/model/payment.entity'
import {
  AGREEMENT_DEFAULT_GRACE_DAYS,
  AGREEMENT_NUMBER_PADDING,
  AGREEMENT_NUMBER_PREFIX,
  AGREEMENT_SEQUENCE_SCOPE,
  AgreementStatus
} from '../constants/receivable.constants'
import {
  CancelPaymentAgreementRequestDto,
  CreatePaymentAgreementRequestDto,
  PayInstallmentRequestDto,
  PaymentAgreementQueryRequestDto
} from '../dto/request/payment-agreement-request.dto'
import { PaymentAgreementResponseDto } from '../dto/response/payment-agreement-response.dto'
import { ReceivableActor } from '../interfaces/receivable.interface'
import { mapAgreementToDto } from '../mapper/receivable-response.mapper'
import { PaymentAgreementInstallment } from '../model/payment-agreement-installment.entity'
import { PaymentAgreementInvoice } from '../model/payment-agreement-invoice.entity'
import { PaymentAgreement } from '../model/payment-agreement.entity'
import { buildEqualInstallments, daysBetween, fromCents, todayIso } from '../utils/installment.util'
import { ReceivableAgingService } from './receivable-aging.service'

const NEXT_SEQUENCE_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

/** Estados en los que el acuerdo sigue abierto. */
const OPEN_AGREEMENT_STATUSES: AgreementStatus[] = ['active', 'defaulted']

/** Acuerdos de pago: creación, cuotas, cumplimiento e incumplimiento. */
@Injectable()
export class PaymentAgreementService {
  constructor(
    @InjectRepository(PaymentAgreement)
    private readonly agreementRepository: Repository<PaymentAgreement>,
    @InjectRepository(PaymentAgreementInstallment)
    private readonly installmentRepository: Repository<PaymentAgreementInstallment>,
    @InjectRepository(PaymentAgreementInvoice)
    private readonly agreementInvoiceRepository: Repository<PaymentAgreementInvoice>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly agingService: ReceivableAgingService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreatePaymentAgreementRequestDto, actor: ReceivableActor): Promise<PaymentAgreementResponseDto> {
    const today = todayIso()
    if (dto.firstDueDate.slice(0, 10) < today) throw new BadRequestException('firstDueDate cannot be in the past')
    await this.agingService.debtorIdentity(actor.tenantId, dto.debtorType, dto.debtorId)

    // Solo facturas abiertas del mismo deudor
    const open = await this.agingService.loadOpenInvoices(actor.tenantId, { asOf: today }, { debtorType: dto.debtorType, debtorId: dto.debtorId })
    const openById = new Map(open.map(i => [i.id, i]))
    const missing = dto.invoiceIds.filter(id => !openById.has(id))
    if (missing.length) throw new BadRequestException(`Invoices not open for this debtor: ${missing.join(', ')}`)

    const taken = await this.agreementInvoiceRepository
      .createQueryBuilder('item')
      .innerJoin('item.agreement', 'agreement')
      .where('item.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('item.invoice_id IN (:...ids)', { ids: dto.invoiceIds })
      .andWhere('agreement.status IN (:...statuses)', { statuses: OPEN_AGREEMENT_STATUSES })
      .getMany()
    if (taken.length) throw new ConflictException(`Invoices already in an open agreement: ${taken.map(t => t.invoiceId).join(', ')}`)

    const totalCents = dto.invoiceIds.reduce((acc, id) => acc + openById.get(id).balanceCents, 0)
    const frequency = dto.frequency ?? 'monthly'
    const plan = buildEqualInstallments(totalCents, dto.installmentsCount, dto.firstDueDate.slice(0, 10), frequency)

    const agreementId = await this.auditService.audited(
      async manager => {
        const number = await this.nextNumber(manager, actor.tenantId, today)
        const agreement = await manager.save(
          manager.create(PaymentAgreement, {
            tenantId: actor.tenantId,
            number,
            debtorType: dto.debtorType,
            payerId: dto.debtorType === 'payer' ? dto.debtorId : null,
            patientId: dto.debtorType === 'patient' ? dto.debtorId : null,
            status: 'active',
            totalAmount: fromCents(totalCents),
            installmentsCount: dto.installmentsCount,
            frequency,
            firstDueDate: dto.firstDueDate.slice(0, 10),
            notes: dto.notes?.trim() || null,
            createdBy: actor.userId
          })
        )
        await manager.save(
          dto.invoiceIds.map(invoiceId =>
            manager.create(PaymentAgreementInvoice, {
              tenantId: actor.tenantId,
              agreementId: agreement.id,
              invoiceId,
              balanceAtAgreement: fromCents(openById.get(invoiceId).balanceCents)
            })
          )
        )
        await manager.save(
          plan.map(item =>
            manager.create(PaymentAgreementInstallment, {
              tenantId: actor.tenantId,
              agreementId: agreement.id,
              number: item.number,
              dueDate: item.dueDate,
              amount: fromCents(item.amountCents),
              status: 'pending'
            })
          )
        )
        return agreement.id
      },
      agreementId => ({
        action: 'CREATE',
        resourceType: 'payment_agreement',
        resourceId: agreementId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: {
          debtorType: dto.debtorType,
          debtorId: dto.debtorId,
          invoices: dto.invoiceIds.length,
          total: fromCents(totalCents),
          installments: plan.length
        }
      })
    )
    return this.findById(agreementId, actor)
  }

  async list(query: PaymentAgreementQueryRequestDto, actor: ReceivableActor): Promise<PaymentAgreementResponseDto[]> {
    const qb = this.agreementRepository
      .createQueryBuilder('agreement')
      .leftJoinAndSelect('agreement.installments', 'installment')
      .leftJoinAndSelect('agreement.invoices', 'item')
      .leftJoinAndSelect('item.invoice', 'invoice')
      .where('agreement.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (query.status) qb.andWhere('agreement.status = :status', { status: query.status })
    if (query.debtorType) qb.andWhere('agreement.debtor_type = :debtorType', { debtorType: query.debtorType })
    if (query.debtorId) qb.andWhere('(agreement.payer_id = :debtorId OR agreement.patient_id = :debtorId)', { debtorId: query.debtorId })
    const agreements = await qb.orderBy('agreement.created_at', 'DESC').getMany()
    const today = todayIso()
    for (const agreement of agreements) await this.applyDefaultRule(agreement, today, actor)
    return agreements.map(a => mapAgreementToDto(a, today))
  }

  async findById(id: string, actor: ReceivableActor): Promise<PaymentAgreementResponseDto> {
    const agreement = await this.load(id, actor.tenantId)
    const today = todayIso()
    await this.applyDefaultRule(agreement, today, actor)
    return mapAgreementToDto(agreement, today)
  }

  /** Marca una cuota como pagada referenciando un pago aprobado de una factura del acuerdo. */
  async payInstallment(
    id: string,
    installmentId: string,
    dto: PayInstallmentRequestDto,
    actor: ReceivableActor
  ): Promise<PaymentAgreementResponseDto> {
    const agreement = await this.load(id, actor.tenantId)
    if (!OPEN_AGREEMENT_STATUSES.includes(agreement.status)) throw new ConflictException(`Agreement is ${agreement.status}`)
    const installment = agreement.installments.find(i => i.id === installmentId)
    if (!installment) throw new NotFoundException('Installment not found')
    if (installment.status === 'paid') throw new ConflictException('Installment already paid')

    const payment = await this.paymentRepository.findOne({ where: { id: dto.paymentId, tenantId: actor.tenantId } })
    if (!payment) throw new NotFoundException('Payment not found')
    if (payment.status !== 'approved') throw new BadRequestException('Payment is not approved')
    if (!agreement.invoices.some(item => item.invoiceId === payment.invoiceId)) {
      throw new BadRequestException('Payment does not belong to any invoice of the agreement')
    }
    const used = await this.installmentRepository.findOne({ where: { tenantId: actor.tenantId, paymentId: payment.id } })
    if (used) throw new ConflictException('Payment already applied to another installment')

    installment.status = 'paid'
    installment.paymentId = payment.id
    installment.paidAt = payment.paidAt ?? payment.createdAt
    installment.paidMarkedBy = actor.userId

    const previous = agreement.status
    await this.auditService.audited(
      async manager => {
        await manager.withRepository(this.installmentRepository).save(installment)
        if (agreement.installments.every(i => i.status === 'paid')) {
          agreement.status = 'fulfilled'
          agreement.fulfilledAt = new Date()
          await manager
            .withRepository(this.agreementRepository)
            .update({ id: agreement.id, tenantId: actor.tenantId }, { status: 'fulfilled', fulfilledAt: agreement.fulfilledAt })
        }
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'payment_agreement',
        resourceId: agreement.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: previous },
        afterSummary: { installment: installment.number, paymentId: payment.id, status: agreement.status }
      })
    )
    return this.findById(agreement.id, actor)
  }

  async cancel(id: string, dto: CancelPaymentAgreementRequestDto, actor: ReceivableActor): Promise<PaymentAgreementResponseDto> {
    const agreement = await this.load(id, actor.tenantId)
    if (!OPEN_AGREEMENT_STATUSES.includes(agreement.status)) throw new ConflictException(`Agreement is ${agreement.status}`)
    const previous = agreement.status
    await this.auditService.audited(
      manager =>
        manager
          .withRepository(this.agreementRepository)
          .update(
            { id: agreement.id, tenantId: actor.tenantId },
            { status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor.userId, cancelReason: dto.reason.trim() }
          ),
      () => ({
        action: 'UPDATE',
        resourceType: 'payment_agreement',
        resourceId: agreement.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: previous },
        afterSummary: { status: 'cancelled', reason: dto.reason.trim() }
      })
    )
    return this.findById(agreement.id, actor)
  }

  /** Revisa todos los acuerdos vigentes y marca incumplidos; devuelve los que cambiaron. */
  async evaluateDefaults(actor: ReceivableActor): Promise<PaymentAgreementResponseDto[]> {
    const agreements = await this.agreementRepository.find({
      where: { tenantId: actor.tenantId, status: 'active' },
      relations: { installments: true, invoices: { invoice: true } }
    })
    const today = todayIso()
    const changed: PaymentAgreement[] = []
    for (const agreement of agreements) if (await this.applyDefaultRule(agreement, today, actor)) changed.push(agreement)
    return changed.map(a => mapAgreementToDto(a, today))
  }

  /** Incumplido si alguna cuota pendiente supera los días de gracia tras su vencimiento. */
  private async applyDefaultRule(agreement: PaymentAgreement, today: string, actor: ReceivableActor): Promise<boolean> {
    if (agreement.status !== 'active') return false
    const late = (agreement.installments ?? []).filter(i => i.status === 'pending' && daysBetween(i.dueDate, today) > AGREEMENT_DEFAULT_GRACE_DAYS)
    if (!late.length) return false
    agreement.status = 'defaulted'
    agreement.defaultedAt = new Date()
    await this.auditService.audited(
      manager =>
        manager
          .withRepository(this.agreementRepository)
          .update({ id: agreement.id, tenantId: agreement.tenantId, status: 'active' }, { status: 'defaulted', defaultedAt: agreement.defaultedAt }),
      () => ({
        action: 'UPDATE',
        resourceType: 'payment_agreement',
        resourceId: agreement.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: 'active' },
        afterSummary: { status: 'defaulted', lateInstallments: late.map(i => i.number), graceDays: AGREEMENT_DEFAULT_GRACE_DAYS }
      })
    )
    return true
  }

  private async load(id: string, tenantId: string): Promise<PaymentAgreement> {
    const agreement = await this.agreementRepository.findOne({
      where: { id, tenantId },
      relations: { installments: true, invoices: { invoice: true } }
    })
    if (!agreement) throw new NotFoundException('Payment agreement not found')
    return agreement
  }

  private async nextNumber(manager: EntityManager, tenantId: string, today: string): Promise<string> {
    const year = today.slice(0, 4)
    const [row] = await manager.query(NEXT_SEQUENCE_SQL, [tenantId, AGREEMENT_SEQUENCE_SCOPE, year])
    return `${AGREEMENT_NUMBER_PREFIX}-${year}-${String(row.last_value).padStart(AGREEMENT_NUMBER_PADDING, '0')}`
  }
}
