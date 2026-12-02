import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { InsuredBillingService } from './insured-billing.service'
import { SequenceService } from 'src/common/sequence/sequence.service'
import { parseIsoDate, toIsoDate } from 'src/common/utils/date.util'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { NotificationService } from 'src/notification/notification.service'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { DEFAULT_CURRENCY, DEFAULT_INVOICE_DUE_DAYS, INVOICE_NUMBER_PREFIX, PAYABLE_INVOICE_STATUSES } from '../constants/billing.constants'
import { BillingSummary, InvoiceFilters } from '../interfaces/billing.interface'
import { Invoice } from '../model/invoice.entity'
import { InvoiceLine } from '../model/invoice-line.entity'
import { CreateInvoiceRequestDto } from '../dto/request/create-invoice-request.dto'
import { UpdateInvoiceRequestDto } from '../dto/request/update-invoice-request.dto'
import { InvoiceLineRequestDto } from '../dto/request/invoice-line-request.dto'
import { VoidInvoiceRequestDto } from '../dto/request/void-invoice-request.dto'
import { InvoiceResponseDto } from '../dto/response/invoice-response.dto'
import { mapInvoiceToDto } from '../mapper/billing-response.mapper'
import { computeLine, fromCents, sumTotals } from '../utils/money.util'

const PATIENT_SUMMARY_SQL = `
  SELECT
    COALESCE(SUM("total" - "credited_total"), 0) AS total_billed,
    COALESCE(SUM("amount_paid"), 0) AS total_paid,
    COALESCE(SUM("balance") FILTER (WHERE "status" IN ('issued', 'partially_paid')), 0) AS outstanding,
    COALESCE(SUM("balance") FILTER (WHERE "status" IN ('issued', 'partially_paid') AND "due_date" < CURRENT_DATE), 0) AS overdue,
    COUNT(*) FILTER (WHERE "status" IN ('issued', 'partially_paid'))::int AS open_invoices
  FROM "invoices"
  WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "bill_to" = 'patient' AND "status" NOT IN ('draft', 'void')
`

@Injectable()
export class InvoiceService {
  constructor(
    @InjectRepository(Invoice)
    private readonly invoiceRepository: Repository<Invoice>,
    @InjectRepository(Appointment)
    private readonly appointmentRepository: Repository<Appointment>,
    @InjectRepository(InsuranceCoverage)
    private readonly coverageRepository: Repository<InsuranceCoverage>,
    private readonly portalPatientService: PortalPatientService,
    private readonly sequenceService: SequenceService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
    private readonly insuredBillingService: InsuredBillingService
  ) {}

  async createDraft(dto: CreateInvoiceRequestDto, tenantId: string, facilityId: string, actorUserId: string): Promise<InvoiceResponseDto> {
    if (!facilityId) throw new ForbiddenException('Active facility context is required')
    if (dto.insuranceCoverageId) {
      throw new BadRequestException('Insured services are billed with POST /billing/invoices/insured (agreement prices, copays and authorizations)')
    }
    await this.portalPatientService.assertPatientExists(dto.patientId, tenantId)
    await this.assertReferences(tenantId, dto.patientId, dto.appointmentId, dto.insuranceCoverageId)

    const invoiceId = await this.auditService.audited(
      async manager => {
        const invoice = await manager.getRepository(Invoice).save(
          manager.getRepository(Invoice).create({
            tenantId,
            facilityId,
            patientId: dto.patientId,
            status: 'draft',
            currency: DEFAULT_CURRENCY,
            appointmentId: dto.appointmentId ?? null,
            insuranceCoverageId: dto.insuranceCoverageId ?? null,
            dueDate: dto.dueDate ?? null,
            notes: dto.notes ?? null,
            createdBy: actorUserId
          })
        )
        await this.replaceLines(manager, invoice, dto.lines)
        return invoice.id
      },
      invoiceId => ({ action: 'CREATE', resourceType: 'invoice', resourceId: invoiceId, tenantId, facilityId })
    )
    return this.findById(invoiceId, tenantId)
  }

  /**
   * Edición de borrador: la factura se bloquea (FOR UPDATE) y el estado se vuelve a comprobar DENTRO de la transacción.
   * Antes se comprobaba fuera: una emisión simultánea dejaba editar (y reescribir líneas y saldo de) una factura emitida.
   */
  async updateDraft(id: string, dto: UpdateInvoiceRequestDto, tenantId: string): Promise<InvoiceResponseDto> {
    const current = await this.getOrFail(id, tenantId)
    if (current.status !== 'draft') throw new ConflictException('Only draft invoices can be modified')
    await this.assertReferences(tenantId, current.patientId, dto.appointmentId, dto.insuranceCoverageId)

    await this.auditService.audited(
      async manager => {
        const invoice = await manager.getRepository(Invoice).findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!invoice) throw new NotFoundException('Invoice not found')
        if (invoice.status !== 'draft') throw new ConflictException('Only draft invoices can be modified')
        if (invoice.accountGroupId && dto.lines) {
          throw new ConflictException('Lines of an insured account are priced by the agreement; recreate the account instead of editing it')
        }
        if (dto.appointmentId !== undefined) invoice.appointmentId = dto.appointmentId
        if (dto.insuranceCoverageId !== undefined) invoice.insuranceCoverageId = dto.insuranceCoverageId
        if (dto.dueDate !== undefined) invoice.dueDate = dto.dueDate
        if (dto.notes !== undefined) invoice.notes = dto.notes
        await manager.getRepository(Invoice).save(invoice)
        if (dto.lines) await this.replaceLines(manager, invoice, dto.lines)
      },
      () => ({ action: 'UPDATE', resourceType: 'invoice', resourceId: id, tenantId })
    )
    return this.findById(id, tenantId)
  }

  async issue(id: string, tenantId: string): Promise<InvoiceResponseDto> {
    const issued = await this.auditService.audited(
      async manager => {
        const invoice = await manager.getRepository(Invoice).findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!invoice) throw new NotFoundException('Invoice not found')
        if (invoice.status !== 'draft') throw new ConflictException('Only draft invoices can be issued')
        if (invoice.total <= 0) throw new BadRequestException('An invoice must have a positive total to be issued')

        const now = new Date()
        const [facility]: Array<{ timezone: string }> = await manager.query('SELECT "timezone" FROM "facilities" WHERE "id" = $1', [
          invoice.facilityId
        ])
        const sequence = await this.sequenceService.next(
          manager,
          tenantId,
          'invoice',
          { prefix: INVOICE_NUMBER_PREFIX },
          now,
          facility?.timezone ?? 'UTC'
        )
        invoice.number = sequence.formatted
        invoice.status = 'issued'
        invoice.issuedAt = now
        invoice.dueDate = invoice.dueDate ?? toIsoDate(new Date(now.getTime() + DEFAULT_INVOICE_DUE_DAYS * 86_400_000))
        invoice.amountPaid = 0
        invoice.balance = invoice.total
        await this.insuredBillingService.consumeAuthorizations(manager, invoice)
        return manager.getRepository(Invoice).save(invoice)
      },
      issued => ({
        action: 'STATE_CHANGE',
        resourceType: 'invoice',
        resourceId: issued.id,
        tenantId,
        afterSummary: { status: 'issued', number: issued.number, total: issued.total }
      })
    )
    await this.notificationService.notifyPatientSafely({
      tenantId,
      patientId: issued.patientId,
      type: 'billing',
      title: 'Nueva factura disponible',
      body: `Se emitió la factura ${issued.number} por ${issued.total.toLocaleString('es-CO')} ${issued.currency}. Vence el ${issued.dueDate}.`,
      link: `/portal/billing/invoices/${issued.id}`,
      resourceType: 'invoice',
      resourceId: issued.id
    })
    return this.findById(issued.id, tenantId)
  }

  /**
   * Anulación con la factura bloqueada: un pago simultáneo espera y, al continuar, ve la factura anulada (o la anulación
   * ve el pago y se rechaza). No se anulan facturas incluidas en una radicación vigente ante el pagador.
   */
  async void(id: string, dto: VoidInvoiceRequestDto, tenantId: string, actorUserId: string): Promise<InvoiceResponseDto> {
    let before: Invoice['status'] = 'draft'
    const invoice = await this.auditService.audited(
      async manager => {
        const locked = await manager.getRepository(Invoice).findOne({ where: { id, tenantId }, lock: { mode: 'pessimistic_write' } })
        if (!locked) throw new NotFoundException('Invoice not found')
        if (locked.status === 'void') throw new ConflictException('Invoice is already void')
        if (locked.status !== 'draft') {
          throw new ConflictException('Issued invoices cannot be voided; issue a credit note instead (POST /billing/invoices/:id/credit-notes)')
        }
        if (locked.amountPaid > 0) throw new ConflictException('Invoices with registered payments cannot be voided')
        const filed: unknown[] = await manager.query(
          'SELECT 1 FROM "claim_filing_invoices" WHERE "invoice_id" = $1 AND "tenant_id" = $2 AND "active" = true LIMIT 1',
          [id, tenantId]
        )
        if (filed.length) throw new ConflictException('Invoice is part of an active claim filing; remove it from the filing first')
        const inProgress: unknown[] = await manager.query(
          `SELECT 1 FROM "payments" WHERE "invoice_id" = $1 AND "tenant_id" = $2 AND "status" = 'pending' LIMIT 1`,
          [id, tenantId]
        )
        if (inProgress.length) throw new ConflictException('Invoice has an online payment in progress; wait for it to be confirmed')
        before = locked.status
        locked.status = 'void'
        locked.balance = 0
        locked.voidedAt = new Date()
        locked.voidedBy = actorUserId
        locked.voidReason = dto.reason
        return manager.getRepository(Invoice).save(locked)
      },
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'invoice',
        resourceId: id,
        tenantId,
        beforeSummary: { status: before },
        afterSummary: { status: 'void', reason: dto.reason }
      })
    )
    if (before !== 'draft') {
      await this.notificationService.notifyPatientSafely({
        tenantId,
        patientId: invoice.patientId,
        type: 'billing',
        title: 'Factura anulada',
        body: `La factura ${invoice.number} fue anulada. Motivo: ${dto.reason}`,
        resourceType: 'invoice',
        resourceId: invoice.id
      })
    }
    return this.findById(id, tenantId)
  }

  async list(tenantId: string, filters: InvoiceFilters = {}): Promise<InvoiceResponseDto[]> {
    const query = this.invoiceRepository.createQueryBuilder('invoice').where('invoice.tenant_id = :tenantId', { tenantId })
    if (filters.patientId) query.andWhere('invoice.patient_id = :patientId', { patientId: filters.patientId })
    if (filters.status) query.andWhere('invoice.status = :status', { status: filters.status })
    if (filters.excludeDrafts) query.andWhere("invoice.status <> 'draft'")
    if (filters.billTo) query.andWhere('invoice.bill_to = :billTo', { billTo: filters.billTo })
    if (filters.from) query.andWhere('invoice.created_at >= :from', { from: parseIsoDate(filters.from, 'from') })
    if (filters.to) query.andWhere('invoice.created_at <= :to', { to: parseIsoDate(filters.to, 'to') })

    const invoices = await query.orderBy('invoice.created_at', 'DESC').getMany()
    return invoices.map(mapInvoiceToDto)
  }

  /** Detalle con líneas y pagos. Con `patientId` valida que la factura pertenezca al paciente (portal). */
  async findById(id: string, tenantId: string, patientId?: string): Promise<InvoiceResponseDto> {
    const invoice = await this.invoiceRepository.findOne({
      // Portal: el paciente solo ve lo que debe ÉL (no las cuentas cobradas a su EPS).
      where: patientId ? { id, tenantId, patientId, billTo: 'patient' as const } : { id, tenantId },
      relations: { lines: true, payments: true }
    })
    if (!invoice || (patientId && invoice.status === 'draft')) throw new NotFoundException('Invoice not found')
    return mapInvoiceToDto(invoice)
  }

  async summaryForPatient(tenantId: string, patientId: string): Promise<BillingSummary> {
    const [row] = await this.dataSource.query(PATIENT_SUMMARY_SQL, [tenantId, patientId])
    const amount = (value: string | number) => fromCents(Math.round(Number(value) * 100))
    return {
      currency: DEFAULT_CURRENCY,
      totalBilled: amount(row.total_billed),
      totalPaid: amount(row.total_paid),
      outstandingBalance: amount(row.outstanding),
      overdueBalance: amount(row.overdue),
      openInvoices: Number(row.open_invoices)
    }
  }

  isPayable(invoice: Invoice): boolean {
    return PAYABLE_INVOICE_STATUSES.includes(invoice.status)
  }

  private async replaceLines(manager: EntityManager, invoice: Invoice, lines: InvoiceLineRequestDto[]): Promise<void> {
    const repository = manager.getRepository(InvoiceLine)
    await repository.delete({ invoiceId: invoice.id })

    const computed = lines.map(line => computeLine(line))
    await repository.save(
      lines.map((line, index) =>
        repository.create({
          tenantId: invoice.tenantId,
          invoiceId: invoice.id,
          position: index + 1,
          serviceCode: line.serviceCode,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: fromCents(computed[index].discountCents),
          taxRate: line.taxRate ?? 0,
          taxAmount: fromCents(computed[index].taxCents),
          total: fromCents(computed[index].totalCents)
        })
      )
    )

    const totals = sumTotals(computed)
    Object.assign(invoice, totals, { amountPaid: 0, balance: 0 })
    await manager.getRepository(Invoice).save(invoice)
  }

  private async assertReferences(tenantId: string, patientId: string, appointmentId?: string, coverageId?: string): Promise<void> {
    if (appointmentId) {
      const exists = await this.appointmentRepository.exists({ where: { id: appointmentId, tenantId, patientId } })
      if (!exists) throw new BadRequestException('Appointment does not belong to the patient')
    }
    if (coverageId) {
      const exists = await this.coverageRepository.exists({ where: { id: coverageId, tenantId, patientId } })
      if (!exists) throw new BadRequestException('Insurance coverage does not belong to the patient')
    }
  }

  private async getOrFail(id: string, tenantId: string): Promise<Invoice> {
    const invoice = await this.invoiceRepository.findOne({ where: { id, tenantId } })
    if (!invoice) throw new NotFoundException('Invoice not found')
    return invoice
  }
}
