import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron, CronExpression } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'crypto'
import { DataSource, EntityManager, QueryFailedError, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { logContextStorage } from 'src/common/logging/log-context.storage'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { SequenceService } from 'src/common/sequence/sequence.service'
import { NotificationService } from 'src/notification/notification.service'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PAYMENT_RECEIPT_PREFIX, PortalPaymentMethod } from '../constants/billing.constants'
import { ApplyPaymentInput } from '../interfaces/billing.interface'
import { Invoice } from '../model/invoice.entity'
import { Payment } from '../model/payment.entity'
import { PaymentGatewayService } from '../gateway/payment-gateway.service'
import { RegisterPaymentRequestDto } from '../dto/request/register-payment-request.dto'
import { PortalPaymentRequestDto } from '../dto/request/portal-payment-request.dto'
import { PaymentResponseDto } from '../dto/response/payment-response.dto'
import { mapPaymentToDto } from '../mapper/billing-response.mapper'
import { fromCents, toCents } from '../utils/money.util'
import { InvoiceService } from './invoice.service'

const UNIQUE_VIOLATION = '23505'
/** Un pago `pending` se concilia con la pasarela pasado este tiempo sin respuesta. */
const DEFAULT_RECONCILE_AFTER_SECONDS = 120
/** Si la pasarela no conoce el cargo tras este tiempo, el pago se da por rechazado (nunca se cobró). */
const DEFAULT_PENDING_EXPIRE_MINUTES = 30

interface GatewayOutcome {
  approved: boolean
  transactionId: string | null
  failureReason?: string | null
}

/**
 * Pagos.
 * - Ventanilla: una sola transacción con la factura bloqueada.
 * - Portal (pasarela), en dos fases para no perder dinero:
 *   1) reserva: pago `pending` con clave de idempotencia (factura bloqueada; la reserva cuenta contra el saldo);
 *   2) cobro en la pasarela FUERA de la transacción (sin bloqueos largos), con la misma clave;
 *   3) confirmación con la factura bloqueada. Si la pasarela no responde, el pago queda `pending` y la conciliación
 *      lo resuelve consultando a la pasarela: nunca hay un cobro sin registro ni un registro sin cobro.
 */
@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name)
  private reconciling = false

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly invoiceService: InvoiceService,
    private readonly paymentGateway: PaymentGatewayService,
    private readonly sequenceService: SequenceService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService
  ) {}

  async registerAtFrontDesk(invoiceId: string, dto: RegisterPaymentRequestDto, tenantId: string, actorUserId: string): Promise<PaymentResponseDto> {
    return this.applyAtFrontDesk({
      tenantId,
      invoiceId,
      amount: dto.amount,
      method: dto.method,
      channel: 'front_desk',
      reference: dto.reference ?? null,
      receivedBy: actorUserId
    })
  }

  async payFromPortal(
    invoiceId: string,
    dto: PortalPaymentRequestDto,
    patient: PatientContext,
    idempotencyKey?: string
  ): Promise<PaymentResponseDto> {
    const key = idempotencyKey?.trim().slice(0, 100) || randomUUID()

    // Reintento con la misma clave: se devuelve el mismo pago (nunca un segundo cobro).
    const replay = await this.paymentRepository.findOne({ where: { tenantId: patient.tenantId, idempotencyKey: key } })
    if (replay) return this.replayResult(replay, invoiceId)

    let reservation: { payment: Payment; invoice: Invoice }
    try {
      reservation = await this.reserve(invoiceId, dto, patient, key)
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const existing = await this.paymentRepository.findOne({ where: { tenantId: patient.tenantId, idempotencyKey: key } })
        if (existing) return this.replayResult(existing, invoiceId)
      }
      throw error
    }

    let outcome: GatewayOutcome
    try {
      const charge = await this.paymentGateway.charge({
        tenantId: patient.tenantId,
        invoiceId: reservation.invoice.id,
        invoiceNumber: reservation.invoice.number ?? reservation.invoice.id,
        amountCents: toCents(reservation.payment.amount),
        currency: reservation.payment.currency,
        method: dto.method as PortalPaymentMethod,
        paymentToken: dto.paymentToken,
        idempotencyKey: key
      })
      outcome = { approved: charge.approved, transactionId: charge.transactionId, failureReason: charge.failureReason }
    } catch (error) {
      // Sin respuesta: no se sabe si cobró. Queda `pending` y la conciliación lo resuelve con la pasarela.
      this.logger.warn(`Gateway did not answer for payment ${reservation.payment.id}: ${(error as Error).message}`)
      return mapPaymentToDto(reservation.payment)
    }
    return this.finalize(patient.tenantId, reservation.payment.id, outcome)
  }

  async listForInvoice(invoiceId: string, tenantId: string, patientId?: string): Promise<PaymentResponseDto[]> {
    await this.invoiceService.findById(invoiceId, tenantId, patientId)
    const payments = await this.paymentRepository.find({ where: { invoiceId, tenantId }, order: { createdAt: 'DESC' } })
    return payments.map(mapPaymentToDto)
  }

  async listForPatient(tenantId: string, patientId: string): Promise<PaymentResponseDto[]> {
    const payments = await this.paymentRepository.find({ where: { tenantId, patientId }, order: { createdAt: 'DESC' } })
    return payments.map(mapPaymentToDto)
  }

  /** Concilia los pagos en línea del hospital que siguen `pending` (también lo hace la tarea programada). */
  async reconcileTenant(tenantId: string): Promise<{ checked: number; resolved: number }> {
    const rows: Array<{ id: string; idempotency_key: string; gateway_requested_at: Date }> = await this.dataSource.query(
      `SELECT "id", "idempotency_key", "gateway_requested_at" FROM "payments"
       WHERE "tenant_id" = $1 AND "status" = 'pending' AND "idempotency_key" IS NOT NULL
         AND "gateway_requested_at" < now() - make_interval(secs => $2)`,
      [tenantId, this.reconcileAfterSeconds()]
    )
    let resolved = 0
    for (const row of rows) {
      if (await this.reconcileOne(tenantId, row)) resolved++
    }
    return { checked: rows.length, resolved }
  }

  /** Tarea programada: concilia los pagos pendientes de TODOS los hospitales, cada uno con su propio contexto RLS. */
  @Cron(CronExpression.EVERY_MINUTE, { name: 'payment-reconciliation' })
  async reconcileAll(): Promise<void> {
    if (this.reconciling || this.configService.get<string>('PAYMENT_RECONCILIATION_ENABLED') === 'false') return
    this.reconciling = true
    try {
      const tenants: Array<{ tenant_id: string }> = await this.dataSource.transaction(async manager => {
        await applyRlsContext(manager, { isPlatform: true })
        return manager.query(`SELECT DISTINCT "tenant_id" FROM "payments" WHERE "status" = 'pending' AND "idempotency_key" IS NOT NULL`)
      })
      for (const { tenant_id: tenantId } of tenants) {
        await logContextStorage.run(
          { requestId: randomUUID(), ip: null, tenantId, facilityId: null, actorUserId: null, isPlatformAdmin: false },
          () => this.reconcileTenant(tenantId)
        )
      }
    } catch (error) {
      this.logger.error(`Payment reconciliation failed: ${(error as Error).message}`)
    } finally {
      this.reconciling = false
    }
  }

  // ── Fases ─────────────────────────────────────────────────────────────────

  /** Fase 1: reserva `pending` con la factura bloqueada. Lo reservado por otros pagos en curso no está disponible. */
  private async reserve(invoiceId: string, dto: PortalPaymentRequestDto, patient: PatientContext, key: string) {
    return this.auditService.audited(
      async manager => {
        const invoice = await manager.getRepository(Invoice).findOne({
          where: { id: invoiceId, tenantId: patient.tenantId, patientId: patient.patientId },
          lock: { mode: 'pessimistic_write' }
        })
        if (!invoice || invoice.status === 'draft') throw new NotFoundException('Invoice not found')
        if (!this.invoiceService.isPayable(invoice)) throw new ConflictException(`Invoice in status ${invoice.status} cannot receive payments`)
        const availableCents = toCents(invoice.balance) - (await this.reservedCents(manager, invoice.id))
        const amountCents = dto.amount !== undefined ? toCents(dto.amount) : availableCents
        if (amountCents <= 0) throw new BadRequestException('Payment amount must be positive (or another payment is already in progress)')
        if (amountCents > availableCents) {
          throw new BadRequestException(`Payment exceeds the outstanding balance not already in process (${fromCents(Math.max(availableCents, 0))})`)
        }
        const payment = await manager.getRepository(Payment).save(
          manager.getRepository(Payment).create({
            tenantId: patient.tenantId,
            invoiceId: invoice.id,
            patientId: invoice.patientId,
            amount: fromCents(amountCents),
            currency: invoice.currency,
            method: dto.method,
            channel: 'portal',
            status: 'pending',
            idempotencyKey: key,
            gatewayRequestedAt: new Date()
          })
        )
        return { payment, invoice }
      },
      ({ payment, invoice }) => ({
        action: 'CREATE',
        resourceType: 'payment',
        resourceId: payment.id,
        tenantId: patient.tenantId,
        afterSummary: { invoiceId: invoice.id, amount: payment.amount, status: 'pending', channel: 'portal', method: payment.method }
      })
    )
  }

  /** Fase 3: confirma (o rechaza) un pago `pending` con la factura bloqueada. Idempotente: si ya se resolvió, no hace nada. */
  private async finalize(tenantId: string, paymentId: string, outcome: GatewayOutcome): Promise<PaymentResponseDto> {
    const result = await this.auditService.audited(
      async manager => {
        const pending = await manager.getRepository(Payment).findOne({ where: { id: paymentId, tenantId } })
        if (!pending) throw new NotFoundException('Payment not found')
        const invoice = await manager
          .getRepository(Invoice)
          .findOne({ where: { id: pending.invoiceId, tenantId }, lock: { mode: 'pessimistic_write' } })
        const payment = await manager.getRepository(Payment).findOne({ where: { id: paymentId, tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!invoice || !payment) throw new NotFoundException('Payment not found')
        if (payment.status !== 'pending') return { payment, invoice, changed: false }

        const now = new Date()
        payment.reference = outcome.transactionId ?? payment.reference
        payment.confirmedAt = now
        if (!outcome.approved) {
          payment.status = 'rejected'
          payment.failureReason = (outcome.failureReason ?? 'Payment declined').slice(0, 255)
          return { payment: await manager.getRepository(Payment).save(payment), invoice, changed: true }
        }
        // La reserva garantiza que cabe; se revalida igualmente (la anulación con pagos en curso está bloqueada).
        if (!this.invoiceService.isPayable(invoice) || toCents(payment.amount) > toCents(invoice.balance)) {
          this.logger.error(`PAYMENT ${payment.id} APPROVED BY GATEWAY BUT NOT APPLICABLE to invoice ${invoice.id}: manual refund review required`)
          throw new ConflictException('Approved payment cannot be applied; it stays pending for manual review')
        }
        await this.approve(manager, payment, invoice, now)
        return { payment, invoice, changed: true }
      },
      ({ payment, changed }) =>
        changed
          ? {
              action: 'STATE_CHANGE',
              resourceType: 'payment',
              resourceId: payment.id,
              tenantId,
              beforeSummary: { status: 'pending' },
              afterSummary: { status: payment.status, reference: payment.reference, failureReason: payment.failureReason }
            }
          : null
    )
    if (result.changed && result.payment.status === 'approved') await this.notifyApproved(result.payment, result.invoice)
    return mapPaymentToDto(result.payment)
  }

  private async reconcileOne(tenantId: string, row: { id: string; idempotency_key: string; gateway_requested_at: Date }): Promise<boolean> {
    try {
      const status = await this.paymentGateway.getChargeStatus(row.idempotency_key)
      if (status.status === 'not_found') {
        const ageMinutes = (Date.now() - new Date(row.gateway_requested_at).getTime()) / 60_000
        if (ageMinutes < this.pendingExpireMinutes()) return false
        await this.finalize(tenantId, row.id, {
          approved: false,
          transactionId: null,
          failureReason: 'Expired: the gateway has no record of the charge'
        })
        return true
      }
      await this.finalize(tenantId, row.id, {
        approved: status.status === 'approved',
        transactionId: status.transactionId ?? null,
        failureReason: status.failureReason ?? null
      })
      return true
    } catch (error) {
      this.logger.warn(`Payment ${row.id} not reconciled: ${(error as Error).message}`)
      return false
    }
  }

  /** Ventanilla: una sola transacción; respeta lo reservado por pagos en línea en curso. */
  private async applyAtFrontDesk(input: ApplyPaymentInput): Promise<PaymentResponseDto> {
    const { payment, invoice } = await this.auditService.audited(
      async manager => {
        const invoice = await manager.getRepository(Invoice).findOne({
          where: { id: input.invoiceId, tenantId: input.tenantId },
          lock: { mode: 'pessimistic_write' }
        })
        if (!invoice) throw new NotFoundException('Invoice not found')
        if (!this.invoiceService.isPayable(invoice)) throw new ConflictException(`Invoice in status ${invoice.status} cannot receive payments`)
        const availableCents = toCents(invoice.balance) - (await this.reservedCents(manager, invoice.id))
        const amountCents = input.amount !== undefined ? toCents(input.amount) : availableCents
        if (amountCents <= 0) throw new BadRequestException('Payment amount must be positive')
        if (amountCents > availableCents) {
          throw new BadRequestException(`Payment exceeds the outstanding balance not already in process (${fromCents(Math.max(availableCents, 0))})`)
        }
        const payment = manager.getRepository(Payment).create({
          tenantId: input.tenantId,
          invoiceId: invoice.id,
          patientId: invoice.patientId,
          amount: fromCents(amountCents),
          currency: invoice.currency,
          method: input.method,
          channel: input.channel,
          reference: input.reference ?? null,
          receivedBy: input.receivedBy ?? null
        })
        await this.approve(manager, payment, invoice, new Date())
        return { payment, invoice }
      },
      ({ payment, invoice }) => ({
        action: 'CREATE',
        resourceType: 'payment',
        resourceId: payment.id,
        tenantId: input.tenantId,
        afterSummary: { invoiceId: invoice.id, amount: payment.amount, status: payment.status, channel: payment.channel, method: payment.method }
      })
    )
    await this.notifyApproved(payment, invoice)
    return mapPaymentToDto(payment)
  }

  /** Aprueba: recibo consecutivo y aplicación al saldo (la factura ya está bloqueada por el llamador). */
  private async approve(manager: EntityManager, payment: Payment, invoice: Invoice, now: Date): Promise<void> {
    const receipt = await this.sequenceService.next(manager, invoice.tenantId, 'payment', { prefix: PAYMENT_RECEIPT_PREFIX }, now)
    payment.status = 'approved'
    payment.receiptNumber = receipt.formatted
    payment.paidAt = now
    await manager.getRepository(Payment).save(payment)

    const amountCents = toCents(payment.amount)
    const newBalanceCents = toCents(invoice.balance) - amountCents
    invoice.amountPaid = fromCents(toCents(invoice.amountPaid) + amountCents)
    invoice.balance = fromCents(newBalanceCents)
    invoice.status = newBalanceCents === 0 ? 'paid' : 'partially_paid'
    if (newBalanceCents === 0) invoice.paidAt = now
    await manager.getRepository(Invoice).save(invoice)
  }

  /** Suma de pagos en línea en curso (reservados) de la factura. */
  private async reservedCents(manager: EntityManager, invoiceId: string): Promise<number> {
    const [row]: Array<{ reserved: string | null }> = await manager.query(
      `SELECT COALESCE(SUM("amount"), 0) AS "reserved" FROM "payments" WHERE "invoice_id" = $1 AND "status" = 'pending'`,
      [invoiceId]
    )
    return toCents(Number(row?.reserved ?? 0))
  }

  private replayResult(payment: Payment, invoiceId: string): PaymentResponseDto {
    if (payment.invoiceId !== invoiceId) throw new ConflictException('Idempotency-Key already used for another invoice')
    return mapPaymentToDto(payment)
  }

  private async notifyApproved(payment: Payment, invoice: Invoice): Promise<void> {
    await this.notificationService.notifyPatientSafely({
      tenantId: payment.tenantId,
      patientId: invoice.patientId,
      type: 'payment',
      title: 'Pago recibido',
      body: `Registramos tu pago de ${payment.amount.toLocaleString('es-CO')} ${payment.currency} a la factura ${invoice.number}. Recibo ${payment.receiptNumber}.`,
      link: `/portal/billing/invoices/${invoice.id}`,
      resourceType: 'payment',
      resourceId: payment.id
    })
  }

  private reconcileAfterSeconds(): number {
    const value = Number(this.configService.get<string>('PAYMENT_RECONCILE_AFTER_SECONDS'))
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_RECONCILE_AFTER_SECONDS
  }

  private pendingExpireMinutes(): number {
    const value = Number(this.configService.get<string>('PAYMENT_PENDING_EXPIRE_MINUTES'))
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_PENDING_EXPIRE_MINUTES
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  }
}
