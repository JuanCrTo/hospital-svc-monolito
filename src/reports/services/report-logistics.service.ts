import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DEFAULT_EXPIRING_DAYS } from '../constants/report.constants'
import { Json, ReportScope } from '../interfaces/report.interface'
import { num } from '../utils/csv.util'
import { args, inRange } from '../utils/sql.util'

type Row = Record<string, string | null>

/** Inventario (valorización, rotación, vencimientos, consumo) y, si existen sus tablas, equipos, mantenimiento y compras. */
@Injectable()
export class ReportLogisticsService {
  constructor(private readonly dataSource: DataSource) {}

  async build(s: ReportScope, expiringDays = DEFAULT_EXPIRING_DAYS): Promise<Json> {
    const [inventory, expiring, consumption, optional] = await Promise.all([
      this.inventory(s),
      this.expiring(s, expiringDays),
      this.consumption(s),
      this.optional(s)
    ])
    return { inventory, expiring, consumption, ...optional }
  }

  async inventory(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT COALESCE(sum("quantity_on_hand"), 0)::text AS units, count(*) FILTER (WHERE "quantity_on_hand" > 0)::text AS lots,
              count(DISTINCT "medication_id") FILTER (WHERE "quantity_on_hand" > 0)::text AS meds,
              COALESCE(sum("quantity_on_hand" * "unit_cost"), 0)::text AS value,
              count(*) FILTER (WHERE "quantity_on_hand" > 0 AND "unit_cost" IS NULL)::text AS no_cost
         FROM "inventory_items" WHERE "tenant_id" = $1 AND "facility_id" = ANY($2::uuid[])`,
      [s.tenantId, s.facilityIds]
    )
    const [c]: Row[] = await this.dataSource.query(
      `SELECT COALESCE(-sum(m."quantity"), 0)::text AS units, COALESCE(-sum(m."quantity" * m."unit_cost"), 0)::text AS value
         FROM "stock_movements" m JOIN "facilities" f ON f."id" = m."facility_id"
        WHERE m."tenant_id" = $1 AND m."facility_id" = ANY($2::uuid[]) AND m."movement_type" = 'dispense' AND ${inRange('m."created_at"')}`,
      args(s)
    )
    const onHand = Number(r.units)
    const consumed = Number(c.units)
    return {
      unitsOnHand: onHand,
      lotsWithStock: Number(r.lots),
      medicationsWithStock: Number(r.meds),
      lotsWithoutCost: Number(r.no_cost),
      // Rotación = unidades dispensadas en el rango / unidades en existencia hoy; cobertura = existencia / consumo diario del rango.
      rotation: onHand > 0 ? num(consumed / onHand, 4) : null,
      coverageDays: consumed > 0 ? num(onHand / (consumed / (Math.round((Date.parse(s.to) - Date.parse(s.from)) / 86_400_000) + 1))) : null,
      ...(s.includeMoney ? { valuation: num(r.value) } : {})
    }
  }

  async expiring(s: ReportScope, days: number): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT m."code", m."name", i."lot_number", i."expires_on"::text AS expires_on, i."quantity_on_hand"::text AS qty, (i."expires_on" < current_date) AS expired,
              (i."quantity_on_hand" * i."unit_cost")::text AS value
         FROM "inventory_items" i JOIN "medications" m ON m."id" = i."medication_id"
        WHERE i."tenant_id" = $1 AND i."facility_id" = ANY($2::uuid[]) AND i."quantity_on_hand" > 0 AND i."expires_on" <= current_date + $3::int
        ORDER BY i."expires_on", m."code", i."lot_number" LIMIT 200`,
      [s.tenantId, s.facilityIds, days]
    )
    return {
      windowDays: days,
      lots: rows.length,
      alreadyExpired: rows.filter(r => r.expired as unknown as boolean).length,
      items: rows.map(r => ({
        code: r.code,
        name: r.name,
        lot: r.lot_number,
        expiresOn: r.expires_on,
        quantity: Number(r.qty),
        expired: Boolean(r.expired),
        ...(s.includeMoney ? { value: num(r.value) } : {})
      }))
    }
  }

  async consumption(s: ReportScope): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT med."code", med."name", (-sum(m."quantity"))::text AS units, (-sum(m."quantity" * m."unit_cost"))::text AS value
         FROM "stock_movements" m JOIN "inventory_items" ii ON ii."id" = m."inventory_item_id" JOIN "medications" med ON med."id" = ii."medication_id"
         JOIN "facilities" f ON f."id" = m."facility_id"
        WHERE m."tenant_id" = $1 AND m."facility_id" = ANY($2::uuid[]) AND m."movement_type" = 'dispense' AND ${inRange('m."created_at"')}
        GROUP BY med."code", med."name" ORDER BY sum(m."quantity"), med."code" LIMIT 20`,
      args(s)
    )
    return { top: rows.map(r => ({ code: r.code, name: r.name, units: Number(r.units), ...(s.includeMoney ? { value: num(r.value) } : {}) })) }
  }

  /** Equipos, mantenimiento y compras: solo si sus tablas existen (comprobación defensiva). */
  async optional(s: ReportScope): Promise<Json> {
    const [t]: Row[] = await this.dataSource.query(
      `SELECT to_regclass('public.medical_equipment') IS NOT NULL AS eq, to_regclass('public.maintenance_orders') IS NOT NULL AS mt, to_regclass('public.purchase_orders') IS NOT NULL AS po`
    )
    const out: Json = {}
    if (t.eq) {
      const rows: Row[] = await this.dataSource.query(
        `SELECT "status", count(*)::text AS n FROM "medical_equipment" WHERE "tenant_id" = $1 AND "facility_id" = ANY($2::uuid[]) GROUP BY "status"`,
        [s.tenantId, s.facilityIds]
      )
      out.equipment = { byStatus: Object.fromEntries(rows.map(r => [r.status, Number(r.n)])) }
    }
    if (t.mt) {
      const rows: Row[] = await this.dataSource.query(
        `SELECT m."status", count(*)::text AS n, COALESCE(sum(m."total_cost"), 0)::text AS cost
           FROM "maintenance_orders" m JOIN "facilities" f ON f."id" = m."facility_id"
          WHERE m."tenant_id" = $1 AND m."facility_id" = ANY($2::uuid[]) AND ${inRange('m."created_at"')} GROUP BY m."status"`,
        args(s)
      )
      out.maintenance = {
        byStatus: Object.fromEntries(rows.map(r => [r.status, Number(r.n)])),
        ...(s.includeMoney ? { cost: num(rows.reduce((a, r) => a + Number(r.cost), 0)) } : {})
      }
    }
    if (t.po) {
      const rows: Row[] = await this.dataSource.query(
        `SELECT p."status", count(*)::text AS n, COALESCE(sum(p."total"), 0)::text AS total
           FROM "purchase_orders" p JOIN "facilities" f ON f."id" = p."facility_id"
          WHERE p."tenant_id" = $1 AND p."facility_id" = ANY($2::uuid[]) AND ${inRange('p."created_at"')} GROUP BY p."status"`,
        args(s)
      )
      out.purchasing = {
        byStatus: Object.fromEntries(rows.map(r => [r.status, Number(r.n)])),
        ...(s.includeMoney ? { orderedTotal: num(rows.reduce((a, r) => a + Number(r.total), 0)) } : {})
      }
    }
    return out
  }
}
