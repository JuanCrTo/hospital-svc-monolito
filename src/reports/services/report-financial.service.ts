import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { Json, ReportScope } from '../interfaces/report.interface'
import { num } from '../utils/csv.util'
import { args, inRange } from '../utils/sql.util'

type Row = Record<string, string | null>
const BILLED = `('issued','partially_paid','paid','credited')`

/** Cifras de dinero: SIEMPRE exigen `report:financial` (lo valida el controlador y el alcance). */
@Injectable()
export class ReportFinancialService {
  constructor(private readonly dataSource: DataSource) {}

  async build(scope: ReportScope): Promise<Json> {
    const [billing, collections, aging, glosas, byPayer, byService] = await Promise.all([
      this.billing(scope),
      this.collections(scope),
      this.aging(scope),
      this.glosas(scope),
      this.byPayer(scope),
      this.byService(scope)
    ])
    return { billing, collections, receivablesAging: aging, glosas, revenueByPayer: byPayer, revenueByService: byService }
  }

  async billing(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT count(*)::text AS invoices, COALESCE(sum(i."subtotal"), 0)::text AS subtotal, COALESCE(sum(i."discount_total"), 0)::text AS discounts,
              COALESCE(sum(i."tax_total"), 0)::text AS taxes, COALESCE(sum(i."total"), 0)::text AS total, COALESCE(sum(i."credited_total"), 0)::text AS credited
         FROM "invoices" i JOIN "facilities" f ON f."id" = i."facility_id"
        WHERE i."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND i."status" IN ${BILLED} AND ${inRange('i."issued_at"')}`,
      args(s)
    )
    return {
      invoiceCount: Number(r.invoices),
      subtotal: num(r.subtotal),
      discounts: num(r.discounts),
      taxes: num(r.taxes),
      total: num(r.total),
      creditedTotal: num(r.credited)
    }
  }

  async collections(s: ReportScope): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT p."method", count(*)::text AS n, sum(p."amount")::text AS amount
         FROM "payments" p JOIN "invoices" i ON i."id" = p."invoice_id" JOIN "facilities" f ON f."id" = i."facility_id"
        WHERE p."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND p."status" = 'approved' AND ${inRange('p."paid_at"')} GROUP BY p."method" ORDER BY p."method"`,
      args(s)
    )
    return {
      paymentCount: rows.reduce((a, r) => a + Number(r.n), 0),
      total: num(rows.reduce((a, r) => a + Number(r.amount), 0)),
      byMethod: rows.map(r => ({ method: r.method, payments: Number(r.n), amount: num(r.amount) }))
    }
  }

  /** Cartera por edades: saldo ACTUAL de facturas abiertas emitidas hasta `to`, según los días de vencimiento al corte `to`. */
  async aging(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `WITH open AS (
         SELECT i."balance", ($3::date - COALESCE(i."due_date", (i."issued_at" AT TIME ZONE f."timezone")::date)) AS overdue
           FROM "invoices" i JOIN "facilities" f ON f."id" = i."facility_id"
          WHERE i."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND i."status" IN ('issued','partially_paid') AND i."balance" > 0
            AND i."issued_at" < (($3::date + 1)::timestamp AT TIME ZONE f."timezone"))
       SELECT count(*)::text AS invoices, COALESCE(sum("balance"), 0)::text AS total,
              COALESCE(sum("balance") FILTER (WHERE overdue <= 0), 0)::text AS cur,
              COALESCE(sum("balance") FILTER (WHERE overdue BETWEEN 1 AND 30), 0)::text AS d30,
              COALESCE(sum("balance") FILTER (WHERE overdue BETWEEN 31 AND 60), 0)::text AS d60,
              COALESCE(sum("balance") FILTER (WHERE overdue BETWEEN 61 AND 90), 0)::text AS d90,
              COALESCE(sum("balance") FILTER (WHERE overdue > 90), 0)::text AS d90p FROM open`,
      [s.tenantId, s.facilityIds, s.to]
    )
    return {
      asOf: s.to,
      openInvoices: Number(r.invoices),
      total: num(r.total),
      current: num(r.cur),
      d1_30: num(r.d30),
      d31_60: num(r.d60),
      d61_90: num(r.d90),
      d90_plus: num(r.d90p)
    }
  }

  async glosas(s: ReportScope): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT g."status", count(*)::text AS n, sum(g."amount")::text AS amount, COALESCE(sum(g."accepted_amount"), 0)::text AS accepted, COALESCE(sum(g."rejected_amount"), 0)::text AS rejected
         FROM "claim_glosas" g JOIN "invoices" i ON i."id" = g."invoice_id" JOIN "facilities" f ON f."id" = i."facility_id"
        WHERE g."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND g."notified_at" BETWEEN $3::date AND $4::date GROUP BY g."status" ORDER BY g."status"`,
      args(s)
    )
    return {
      count: rows.reduce((a, r) => a + Number(r.n), 0),
      amount: num(rows.reduce((a, r) => a + Number(r.amount), 0)),
      byStatus: rows.map(r => ({
        status: r.status,
        count: Number(r.n),
        amount: num(r.amount),
        acceptedAmount: num(r.accepted),
        rejectedAmount: num(r.rejected)
      }))
    }
  }

  async byPayer(s: ReportScope): Promise<Json[]> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT COALESCE(pa."name", 'Particular') AS payer, count(*)::text AS n, sum(i."total")::text AS total, sum(i."balance")::text AS balance
         FROM "invoices" i JOIN "facilities" f ON f."id" = i."facility_id" LEFT JOIN "payers" pa ON pa."id" = i."payer_id"
        WHERE i."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND i."status" IN ${BILLED} AND ${inRange('i."issued_at"')}
        GROUP BY 1 ORDER BY sum(i."total") DESC, 1`,
      args(s)
    )
    return rows.map(r => ({ payer: r.payer, invoices: Number(r.n), total: num(r.total), balance: num(r.balance) }))
  }

  async byService(s: ReportScope): Promise<Json[]> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT l."service_code" AS code, max(l."description") AS description, sum(l."quantity")::text AS qty, sum(l."total")::text AS total
         FROM "invoice_lines" l JOIN "invoices" i ON i."id" = l."invoice_id" JOIN "facilities" f ON f."id" = i."facility_id"
        WHERE i."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND i."status" IN ${BILLED} AND ${inRange('i."issued_at"')}
        GROUP BY l."service_code" ORDER BY sum(l."total") DESC, 1 LIMIT 50`,
      args(s)
    )
    return rows.map(r => ({ serviceCode: r.code, description: r.description, quantity: Number(r.qty), total: num(r.total) }))
  }
}
