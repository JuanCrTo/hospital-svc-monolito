import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import {
  AGING_BUCKETS,
  AgingBucketKey,
  DSO_PERIOD_DAYS,
  DebtorType,
  PRIVATE_DEBTOR_KEY,
  PROVISION_RATES,
  RECEIVABLE_INVOICE_STATUSES
} from '../constants/receivable.constants'
import { AgingQueryRequestDto, ReceivableQueryRequestDto } from '../dto/request/receivable-query-request.dto'
import { AgingBucketAmountDto, AgingGroupResponseDto, AgingResponseDto } from '../dto/response/aging-response.dto'
import { DebtorInvoiceDto, DebtorPaymentDto, DebtorResponseDto } from '../dto/response/debtor-response.dto'
import { ProvisionResponseDto, ReceivableSummaryResponseDto } from '../dto/response/receivable-summary-response.dto'
import { OpenInvoice, OpenInvoiceRow, ReceivableFilters } from '../interfaces/receivable.interface'
import { bucketFor, csvCell, fromCents, toCents, todayIso } from '../utils/installment.util'

interface DebtorFilter {
  debtorType: DebtorType
  debtorId: string
}

/** Nombre completo del paciente en SQL. */
const PATIENT_NAME_SQL = `concat_ws(' ', NULLIF(p."firstname", ''), NULLIF(p."middlename", ''), NULLIF(p."lastname", ''), NULLIF(p."secondlastname", ''))`

/** Estado de cartera: aging, detalle por deudor, resumen y provisión. */
@Injectable()
export class ReceivableAgingService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async aging(tenantId: string, query: AgingQueryRequestDto): Promise<AgingResponseDto> {
    const asOf = this.resolveAsOf(query.asOf)
    const invoices = await this.loadOpenInvoices(tenantId, { ...query, asOf })
    const groups = new Map<string, { group: AgingGroupResponseDto; cents: Map<AgingBucketKey, number> }>()
    const totals = new Map<AgingBucketKey, { cents: number; count: number }>()

    for (const invoice of invoices) {
      const key = invoice.debtorType === 'payer' ? invoice.debtorId : PRIVATE_DEBTOR_KEY
      if (!groups.has(key)) {
        groups.set(key, {
          group: {
            debtorType: invoice.debtorType,
            payerId: invoice.debtorType === 'payer' ? invoice.debtorId : null,
            name: invoice.debtorType === 'payer' ? invoice.debtorName : 'Particulares',
            nit: invoice.debtorType === 'payer' ? invoice.debtorDocument : null,
            buckets: this.emptyBuckets(),
            total: 0,
            overdue: 0,
            invoiceCount: 0
          },
          cents: new Map()
        })
      }
      const entry = groups.get(key)
      const bucket = bucketFor(invoice.daysOverdue)
      entry.cents.set(bucket, (entry.cents.get(bucket) ?? 0) + invoice.balanceCents)
      entry.group.buckets.find(b => b.key === bucket).invoiceCount += 1
      entry.group.invoiceCount += 1
      const total = totals.get(bucket) ?? { cents: 0, count: 0 }
      totals.set(bucket, { cents: total.cents + invoice.balanceCents, count: total.count + 1 })
    }

    const result: AgingGroupResponseDto[] = []
    for (const { group, cents } of groups.values()) {
      for (const bucket of group.buckets) bucket.amount = fromCents(cents.get(bucket.key) ?? 0)
      const totalCents = [...cents.values()].reduce((a, b) => a + b, 0)
      group.total = fromCents(totalCents)
      group.overdue = fromCents(totalCents - (cents.get('current') ?? 0))
      result.push(group)
    }
    // Pagadores por mayor saldo; particulares al final
    result.sort((a, b) => (a.debtorType === b.debtorType ? b.total - a.total : a.debtorType === 'payer' ? -1 : 1))

    const totalCents = invoices.reduce((acc, i) => acc + i.balanceCents, 0)
    const currentCents = totals.get('current')?.cents ?? 0
    return {
      asOf,
      groups: result,
      totals: AGING_BUCKETS.map(b => ({
        key: b.key,
        label: b.label,
        amount: fromCents(totals.get(b.key)?.cents ?? 0),
        invoiceCount: totals.get(b.key)?.count ?? 0
      })),
      total: fromCents(totalCents),
      overdue: fromCents(totalCents - currentCents),
      invoiceCount: invoices.length
    }
  }

  /** CSV del aging (una fila por grupo + totales). */
  async agingCsv(tenantId: string, query: AgingQueryRequestDto): Promise<{ filename: string; content: string }> {
    const aging = await this.aging(tenantId, query)
    const header = ['Tipo deudor', 'Pagador ID', 'Deudor', 'NIT', ...AGING_BUCKETS.map(b => b.label), 'Total', 'Vencida', 'Facturas']
    const rows = aging.groups.map(g => [
      g.debtorType === 'payer' ? 'Pagador' : 'Particular',
      g.payerId ?? '',
      g.name,
      g.nit ?? '',
      ...g.buckets.map(b => b.amount.toFixed(2)),
      g.total.toFixed(2),
      g.overdue.toFixed(2),
      g.invoiceCount
    ])
    rows.push([
      'TOTAL',
      '',
      '',
      '',
      ...aging.totals.map(b => b.amount.toFixed(2)),
      aging.total.toFixed(2),
      aging.overdue.toFixed(2),
      aging.invoiceCount
    ])
    const content = [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
    // BOM para que Excel respete UTF-8
    return { filename: `cartera-edades-${aging.asOf}.csv`, content: `﻿${content}\r\n` }
  }

  async debtor(tenantId: string, debtorType: DebtorType, debtorId: string, query: ReceivableQueryRequestDto): Promise<DebtorResponseDto> {
    const asOf = this.resolveAsOf(query.asOf)
    const identity = await this.debtorIdentity(tenantId, debtorType, debtorId)
    const invoices = await this.loadOpenInvoices(tenantId, { asOf, facilityId: query.facilityId }, { debtorType, debtorId })
    const payments = await this.loadPayments(
      tenantId,
      invoices.map(i => i.id),
      asOf
    )

    const buckets = this.emptyBuckets()
    const bucketCents = new Map<AgingBucketKey, number>()
    const items: DebtorInvoiceDto[] = invoices.map(invoice => {
      const bucket = bucketFor(invoice.daysOverdue)
      bucketCents.set(bucket, (bucketCents.get(bucket) ?? 0) + invoice.balanceCents)
      buckets.find(b => b.key === bucket).invoiceCount += 1
      return {
        id: invoice.id,
        number: invoice.number,
        facilityId: invoice.facilityId,
        patientId: invoice.patientId,
        patientName: invoice.patientName,
        issuedAt: invoice.issuedAt,
        dueDate: invoice.dueDate,
        daysOverdue: Math.max(0, invoice.daysOverdue),
        bucket,
        total: fromCents(invoice.totalCents),
        paid: fromCents(invoice.paidCents),
        balance: fromCents(invoice.balanceCents),
        payments: payments.get(invoice.id) ?? []
      }
    })
    for (const bucket of buckets) bucket.amount = fromCents(bucketCents.get(bucket.key) ?? 0)
    const totalCents = invoices.reduce((acc, i) => acc + i.balanceCents, 0)

    return {
      asOf,
      debtorType,
      debtorId,
      name: identity.name,
      document: identity.document,
      total: fromCents(totalCents),
      overdue: fromCents(totalCents - (bucketCents.get('current') ?? 0)),
      maxDaysOverdue: items.reduce((max, i) => Math.max(max, i.daysOverdue), 0),
      buckets,
      invoices: items.sort((a, b) => b.daysOverdue - a.daysOverdue)
    }
  }

  async summary(tenantId: string, query: ReceivableQueryRequestDto): Promise<ReceivableSummaryResponseDto> {
    const asOf = this.resolveAsOf(query.asOf)
    const invoices = await this.loadOpenInvoices(tenantId, { asOf, facilityId: query.facilityId })
    const totalCents = invoices.reduce((acc, i) => acc + i.balanceCents, 0)
    const overdueCents = invoices.filter(i => i.daysOverdue > 0).reduce((acc, i) => acc + i.balanceCents, 0)

    const params: unknown[] = [tenantId, asOf]
    const facilitySql = query.facilityId ? `AND i."facility_id" = $${params.push(query.facilityId)}` : ''
    const [collected] = await this.dataSource.query(
      `SELECT COALESCE(SUM(pm."amount"), 0) AS "amount"
         FROM "payments" pm
         JOIN "invoices" i ON i."id" = pm."invoice_id" AND i."tenant_id" = pm."tenant_id"
        WHERE pm."tenant_id" = $1 AND pm."status" = 'approved'
          AND COALESCE(pm."paid_at", pm."created_at")::date BETWEEN date_trunc('month', $2::date)::date AND $2::date
          ${facilitySql}`,
      params
    )
    const billedParams: unknown[] = [tenantId, asOf, DSO_PERIOD_DAYS, [...RECEIVABLE_INVOICE_STATUSES]]
    const billedFacilitySql = query.facilityId ? `AND i."facility_id" = $${billedParams.push(query.facilityId)}` : ''
    const [billed] = await this.dataSource.query(
      `SELECT COALESCE(SUM(i."total"), 0) AS "amount"
         FROM "invoices" i
        WHERE i."tenant_id" = $1 AND i."status" = ANY($4::varchar[])
          AND i."issued_at"::date > ($2::date - $3::int) AND i."issued_at"::date <= $2::date
          ${billedFacilitySql}`,
      billedParams
    )
    const billedCents = toCents(billed?.amount)

    return {
      asOf,
      total: fromCents(totalCents),
      overdue: fromCents(overdueCents),
      overduePercentage: totalCents > 0 ? Math.round((overdueCents / totalCents) * 10000) / 100 : 0,
      invoiceCount: invoices.length,
      collectedThisMonth: fromCents(toCents(collected?.amount)),
      billedInPeriod: fromCents(billedCents),
      dsoPeriodDays: DSO_PERIOD_DAYS,
      dso: billedCents > 0 ? Math.round((totalCents / billedCents) * DSO_PERIOD_DAYS * 10) / 10 : null
    }
  }

  async provision(tenantId: string, query: ReceivableQueryRequestDto): Promise<ProvisionResponseDto> {
    const asOf = this.resolveAsOf(query.asOf)
    const invoices = await this.loadOpenInvoices(tenantId, { asOf, facilityId: query.facilityId })
    const cents = new Map<AgingBucketKey, number>()
    for (const invoice of invoices) {
      const bucket = bucketFor(invoice.daysOverdue)
      cents.set(bucket, (cents.get(bucket) ?? 0) + invoice.balanceCents)
    }
    let totalBalance = 0
    let totalProvision = 0
    const buckets = AGING_BUCKETS.map(b => {
      const balance = cents.get(b.key) ?? 0
      const provision = Math.round((balance * PROVISION_RATES[b.key]) / 100)
      totalBalance += balance
      totalProvision += provision
      return { key: b.key, label: b.label, balance: fromCents(balance), rate: PROVISION_RATES[b.key], provision: fromCents(provision) }
    })
    return { asOf, buckets, totalBalance: fromCents(totalBalance), totalProvision: fromCents(totalProvision) }
  }

  /**
   * Facturas emitidas, no anuladas, con saldo > 0 a la fecha de corte.
   * Deudor = pagador de la cobertura (insurance_coverages.payer_id); sin pagador = particular (paciente).
   * El saldo se reconstruye con los pagos aprobados hasta la fecha de corte.
   */
  async loadOpenInvoices(tenantId: string, filters: ReceivableFilters, debtor?: DebtorFilter): Promise<OpenInvoice[]> {
    const params: unknown[] = [tenantId, filters.asOf ?? todayIso(), [...RECEIVABLE_INVOICE_STATUSES]]
    const conditions: string[] = []
    if (filters.facilityId) conditions.push(`i."facility_id" = $${params.push(filters.facilityId)}`)
    if (filters.payerId) conditions.push(`py."id" = $${params.push(filters.payerId)}`)
    if (debtor?.debtorType === 'payer') conditions.push(`py."id" = $${params.push(debtor.debtorId)}`)
    if (debtor?.debtorType === 'patient') conditions.push(`py."id" IS NULL AND i."patient_id" = $${params.push(debtor.debtorId)}`)

    const rows: OpenInvoiceRow[] = await this.dataSource.query(
      `SELECT i."id", i."number", i."facility_id", i."patient_id",
              ${PATIENT_NAME_SQL} AS "patient_name", p."identification" AS "patient_identification",
              py."id" AS "payer_id", py."name" AS "payer_name", py."nit" AS "payer_nit",
              i."total", COALESCE(pp."paid", 0) AS "paid_as_of", (i."total" - COALESCE(pp."paid", 0)) AS "balance_as_of",
              i."issued_at", COALESCE(i."due_date", i."issued_at"::date)::text AS "due_date",
              ($2::date - COALESCE(i."due_date", i."issued_at"::date))::int AS "days_overdue"
         FROM "invoices" i
         JOIN "patients" p ON p."id" = i."patient_id" AND p."tenant_id" = i."tenant_id"
         LEFT JOIN "insurance_coverages" ic ON ic."id" = i."insurance_coverage_id"
         LEFT JOIN "payers" py ON py."id" = ic."payer_id" AND py."tenant_id" = i."tenant_id"
         LEFT JOIN LATERAL (
           SELECT SUM(pm."amount") AS "paid"
             FROM "payments" pm
            WHERE pm."invoice_id" = i."id" AND pm."tenant_id" = i."tenant_id" AND pm."status" = 'approved'
              AND COALESCE(pm."paid_at", pm."created_at")::date <= $2::date
         ) pp ON true
        WHERE i."tenant_id" = $1
          AND i."status" = ANY($3::varchar[])
          AND i."issued_at" IS NOT NULL
          AND i."issued_at"::date <= $2::date
          AND (i."total" - COALESCE(pp."paid", 0)) > 0
          ${conditions.map(c => `AND ${c}`).join(' ')}
        ORDER BY i."issued_at" ASC`,
      params
    )
    return rows.map(row => this.toOpenInvoice(row))
  }

  /** Deudor al que se atribuye una factura (pagador o paciente particular). */
  async invoiceDebtor(tenantId: string, invoiceId: string): Promise<DebtorFilter> {
    const [row] = await this.dataSource.query(
      `SELECT i."patient_id", py."id" AS "payer_id"
         FROM "invoices" i
         LEFT JOIN "insurance_coverages" ic ON ic."id" = i."insurance_coverage_id"
         LEFT JOIN "payers" py ON py."id" = ic."payer_id" AND py."tenant_id" = i."tenant_id"
        WHERE i."tenant_id" = $1 AND i."id" = $2`,
      [tenantId, invoiceId]
    )
    if (!row) throw new NotFoundException('Invoice not found')
    return row.payer_id ? { debtorType: 'payer', debtorId: row.payer_id } : { debtorType: 'patient', debtorId: row.patient_id }
  }

  /** Valida que el deudor exista en el tenant y devuelve nombre y documento. */
  async debtorIdentity(tenantId: string, debtorType: DebtorType, debtorId: string): Promise<{ name: string; document: string | null }> {
    const sql =
      debtorType === 'payer'
        ? `SELECT py."name" AS "name", py."nit" AS "document" FROM "payers" py WHERE py."tenant_id" = $1 AND py."id" = $2`
        : `SELECT ${PATIENT_NAME_SQL} AS "name", p."identification" AS "document" FROM "patients" p WHERE p."tenant_id" = $1 AND p."id" = $2`
    const [row] = await this.dataSource.query(sql, [tenantId, debtorId])
    if (!row) throw new NotFoundException(debtorType === 'payer' ? 'Payer not found' : 'Patient not found')
    return { name: row.name, document: row.document ?? null }
  }

  private async loadPayments(tenantId: string, invoiceIds: string[], asOf: string): Promise<Map<string, DebtorPaymentDto[]>> {
    const result = new Map<string, DebtorPaymentDto[]>()
    if (!invoiceIds.length) return result
    const rows = await this.dataSource.query(
      `SELECT pm."id", pm."invoice_id", pm."receipt_number", pm."amount", pm."method", pm."paid_at"
         FROM "payments" pm
        WHERE pm."tenant_id" = $1 AND pm."invoice_id" = ANY($2::uuid[]) AND pm."status" = 'approved'
          AND COALESCE(pm."paid_at", pm."created_at")::date <= $3::date
        ORDER BY COALESCE(pm."paid_at", pm."created_at") ASC`,
      [tenantId, invoiceIds, asOf]
    )
    for (const row of rows) {
      const list = result.get(row.invoice_id) ?? []
      list.push({ id: row.id, receiptNumber: row.receipt_number, amount: fromCents(toCents(row.amount)), method: row.method, paidAt: row.paid_at })
      result.set(row.invoice_id, list)
    }
    return result
  }

  private toOpenInvoice(row: OpenInvoiceRow): OpenInvoice {
    const isPayer = !!row.payer_id
    return {
      id: row.id,
      number: row.number,
      facilityId: row.facility_id,
      patientId: row.patient_id,
      patientName: row.patient_name,
      patientIdentification: row.patient_identification,
      debtorType: isPayer ? 'payer' : 'patient',
      debtorId: isPayer ? row.payer_id : row.patient_id,
      debtorName: isPayer ? row.payer_name : row.patient_name,
      debtorDocument: isPayer ? row.payer_nit : row.patient_identification,
      totalCents: toCents(row.total),
      paidCents: toCents(row.paid_as_of),
      balanceCents: toCents(row.balance_as_of),
      issuedAt: row.issued_at,
      dueDate: row.due_date,
      daysOverdue: Number(row.days_overdue)
    }
  }

  private emptyBuckets(): AgingBucketAmountDto[] {
    return AGING_BUCKETS.map(b => ({ key: b.key, label: b.label, amount: 0, invoiceCount: 0 }))
  }

  private resolveAsOf(asOf?: string): string {
    if (!asOf) return todayIso()
    const value = asOf.slice(0, 10)
    if (Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new BadRequestException('Invalid asOf date')
    return value
  }
}
