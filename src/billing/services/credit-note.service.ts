import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { SequenceService } from 'src/common/sequence/sequence.service'
import { CREDIT_NOTE_PREFIX } from '../constants/billing.constants'
import { CreateCreditNoteRequestDto } from '../dto/request/create-credit-note-request.dto'
import { CreditNote } from '../model/credit-note.entity'
import { Invoice } from '../model/invoice.entity'
import { fromCents, toCents } from '../utils/money.util'

export interface CreditNoteResponse {
  id: string
  invoiceId: string
  number: string
  amount: number
  reason: string
  createdBy: string
  createdAt: Date
}

/**
 * Notas crédito sobre facturas emitidas. Se acredita solo lo pendiente de pago (lo ya pagado requiere reembolso),
 * con la factura bloqueada: no compite con pagos ni con otra nota crédito. Consecutivo propio por año local de la sede.
 */
@Injectable()
export class CreditNoteService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService
  ) {}

  async create(invoiceId: string, dto: CreateCreditNoteRequestDto, tenantId: string, actorUserId: string): Promise<CreditNoteResponse> {
    return this.auditService
      .audited(
        async manager => {
          const invoice = await manager.getRepository(Invoice).findOne({ where: { id: invoiceId, tenantId }, lock: { mode: 'pessimistic_write' } })
          if (!invoice) throw new NotFoundException('Invoice not found')
          if (!['issued', 'partially_paid'].includes(invoice.status)) {
            throw new ConflictException(`Credit notes apply to issued invoices with an outstanding balance (status: ${invoice.status})`)
          }
          const filed: unknown[] = await manager.query(
            'SELECT 1 FROM "claim_filing_invoices" WHERE "invoice_id" = $1 AND "tenant_id" = $2 AND "active" = true LIMIT 1',
            [invoice.id, tenantId]
          )
          if (filed.length) throw new ConflictException('Invoice is part of an active claim filing; the payer must return it first')
          const pending: unknown[] = await manager.query(`SELECT 1 FROM "payments" WHERE "invoice_id" = $1 AND "status" = 'pending' LIMIT 1`, [
            invoice.id
          ])
          if (pending.length) throw new ConflictException('Invoice has an online payment in progress; wait for it to be confirmed')

          const balanceCents = toCents(invoice.balance)
          const amountCents = dto.amount !== undefined ? toCents(dto.amount) : balanceCents
          if (amountCents <= 0) throw new BadRequestException('Credit amount must be positive')
          if (amountCents > balanceCents) {
            throw new BadRequestException(`Credit exceeds the unpaid balance (${fromCents(balanceCents)}); paid amounts require a refund`)
          }

          const [facility]: Array<{ timezone: string }> = await manager.query('SELECT "timezone" FROM "facilities" WHERE "id" = $1', [
            invoice.facilityId
          ])
          const sequence = await this.sequenceService.next(
            manager,
            tenantId,
            'credit_note',
            { prefix: CREDIT_NOTE_PREFIX },
            new Date(),
            facility?.timezone ?? 'UTC'
          )
          const note = await manager.getRepository(CreditNote).save(
            manager.getRepository(CreditNote).create({
              tenantId,
              facilityId: invoice.facilityId,
              invoiceId: invoice.id,
              number: sequence.formatted,
              amount: fromCents(amountCents),
              reason: dto.reason.trim(),
              createdBy: actorUserId
            })
          )

          const before = { status: invoice.status, balance: invoice.balance, creditedTotal: invoice.creditedTotal }
          const newBalanceCents = balanceCents - amountCents
          invoice.creditedTotal = fromCents(toCents(invoice.creditedTotal) + amountCents)
          invoice.balance = fromCents(newBalanceCents)
          if (newBalanceCents === 0) invoice.status = toCents(invoice.amountPaid) === 0 ? 'credited' : 'paid'
          await manager.getRepository(Invoice).save(invoice)
          return { note, invoice, before }
        },
        ({ note, invoice, before }) => [
          {
            action: 'CREATE',
            resourceType: 'credit_note',
            resourceId: note.id,
            tenantId,
            afterSummary: { invoiceId: invoice.id, number: note.number, amount: note.amount, reason: note.reason }
          },
          {
            action: 'UPDATE',
            resourceType: 'invoice',
            resourceId: invoice.id,
            tenantId,
            beforeSummary: before,
            afterSummary: { status: invoice.status, balance: invoice.balance, creditedTotal: invoice.creditedTotal, creditNote: note.number }
          }
        ]
      )
      .then(({ note }) => this.map(note))
  }

  async listForInvoice(invoiceId: string, tenantId: string): Promise<CreditNoteResponse[]> {
    const notes = await this.dataSource.getRepository(CreditNote).find({ where: { invoiceId, tenantId }, order: { createdAt: 'ASC' } })
    return notes.map(note => this.map(note))
  }

  private map(note: CreditNote): CreditNoteResponse {
    return {
      id: note.id,
      invoiceId: note.invoiceId,
      number: note.number,
      amount: note.amount,
      reason: note.reason,
      createdBy: note.createdBy,
      createdAt: note.createdAt
    }
  }
}
