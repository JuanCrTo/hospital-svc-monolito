import { Injectable } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { IndicatorSource } from '../constants/indicator.constants'
import { Row, SourceInfo, SourceResult } from '../interfaces/indicator.interface'

const num = (v: unknown): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
const round4 = (n: number): number => Math.round(n * 10000) / 10000
const ratio = (n: number, d: number, scale = 100): number | null => (d > 0 ? round4((n / d) * scale) : null)

/** Rango [desde, hasta] inclusivo en la zona horaria de la sede (alias `f` = facilities). Parámetros: $1 hospital, $2 sede, $3 desde, $4 hasta. */
const inRange = (column: string): string =>
  `${column} >= (($3::date)::timestamp AT TIME ZONE f."timezone") AND ${column} < (($4::date + 1)::timestamp AT TIME ZONE f."timezone")`

export const SOURCES: Record<IndicatorSource, SourceInfo> = {
  appointment_no_show_rate: {
    code: 'appointment_no_show_rate',
    description: 'Citas no asistidas sobre citas no canceladas del periodo (%)',
    unit: 'percent',
    suggestedDirection: 'lower',
    financial: false,
    requires: []
  },
  bed_occupancy: {
    code: 'bed_occupancy',
    description: 'Días-cama ocupados sobre días-cama disponibles (%)',
    unit: 'percent',
    suggestedDirection: 'higher',
    financial: false,
    requires: []
  },
  lab_tat_hours: {
    code: 'lab_tat_hours',
    description: 'Tiempo promedio (horas) entre la toma y el procesamiento de muestras procesadas en el periodo',
    unit: 'hours',
    suggestedDirection: 'lower',
    financial: false,
    requires: []
  },
  overdue_receivables_pct: {
    code: 'overdue_receivables_pct',
    description: 'Saldo vencido sobre el saldo total de la cartera abierta al cierre del periodo (%). Es cifra financiera',
    unit: 'percent',
    suggestedDirection: 'lower',
    financial: true,
    requires: []
  },
  shift_coverage_pct: {
    code: 'shift_coverage_pct',
    description: 'Personal asignado (hasta la dotación mínima) sobre dotación mínima requerida en turnos del periodo (%)',
    unit: 'percent',
    suggestedDirection: 'higher',
    financial: false,
    requires: []
  },
  preventive_maintenance_compliance_pct: {
    code: 'preventive_maintenance_compliance_pct',
    description: 'Órdenes preventivas con vencimiento en el periodo completadas a más tardar el día de vencimiento (%)',
    unit: 'percent',
    suggestedDirection: 'higher',
    financial: false,
    requires: ['maintenance_orders']
  },
  purchase_delivery_compliance_pct: {
    code: 'purchase_delivery_compliance_pct',
    description: 'Órdenes de compra con fecha esperada en el periodo recibidas completas a más tardar esa fecha (%)',
    unit: 'percent',
    suggestedDirection: 'higher',
    financial: false,
    requires: ['purchase_orders', 'purchase_receipts']
  }
}

/** Cálculo de cada fuente registrada. Las tablas opcionales se comprueban con to_regclass antes de consultarlas. */
@Injectable()
export class IndicatorSourceService {
  list(): SourceInfo[] {
    return Object.values(SOURCES)
  }

  async available(manager: EntityManager, source: IndicatorSource): Promise<boolean> {
    for (const table of SOURCES[source].requires) {
      const [r]: Row[] = await manager.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`public.${table}`])
      if (!r.ok) return false
    }
    return true
  }

  async availability(manager: EntityManager): Promise<Record<string, boolean>> {
    const out: Record<string, boolean> = {}
    for (const s of this.list()) out[s.code] = await this.available(manager, s.code)
    return out
  }

  async compute(
    manager: EntityManager,
    source: IndicatorSource,
    tenantId: string,
    facilityId: string,
    from: string,
    to: string
  ): Promise<SourceResult> {
    const args = [tenantId, facilityId, from, to]
    switch (source) {
      case 'appointment_no_show_rate': {
        const [r]: Row[] = await manager.query(
          `SELECT count(*) FILTER (WHERE a."status" = 'no_show')::text AS n, count(*) FILTER (WHERE a."status" <> 'cancelled')::text AS d
             FROM "appointments" a JOIN "facilities" f ON f."id" = a."facility_id"
            WHERE a."tenant_id" = $1 AND a."facility_id" = $2 AND ${inRange('a."starts_at"')}`,
          args
        )
        return { numerator: num(r.n), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
      case 'bed_occupancy': {
        const [r]: Row[] = await manager.query(
          `WITH w AS (SELECT ($3::date)::timestamp AT TIME ZONE f."timezone" AS s, (($4::date + 1)::timestamp AT TIME ZONE f."timezone") AS e FROM "facilities" f WHERE f."id" = $2)
           SELECT COALESCE((SELECT sum(extract(epoch FROM least(COALESCE(ba."released_at", w.e), w.e) - greatest(ba."assigned_at", w.s)) / 86400)
                              FROM "bed_assignments" ba, w
                             WHERE ba."tenant_id" = $1 AND ba."facility_id" = $2 AND ba."assigned_at" < w.e AND COALESCE(ba."released_at", w.e) > w.s), 0)::text AS n,
                  ((SELECT count(*) FROM "beds" WHERE "tenant_id" = $1 AND "facility_id" = $2) * ($4::date - $3::date + 1))::text AS d`,
          args
        )
        return { numerator: round4(num(r.n)), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
      case 'lab_tat_hours': {
        const [r]: Row[] = await manager.query(
          `SELECT COALESCE(sum(extract(epoch FROM sp."processed_at" - sp."collected_at") / 3600), 0)::text AS n, count(*)::text AS d
             FROM "lab_specimens" sp JOIN "facilities" f ON f."id" = sp."facility_id"
            WHERE sp."tenant_id" = $1 AND sp."facility_id" = $2 AND sp."status" = 'procesada' AND sp."collected_at" IS NOT NULL AND ${inRange('sp."processed_at"')}`,
          args
        )
        return { numerator: round4(num(r.n)), denominator: num(r.d), value: ratio(num(r.n), num(r.d), 1) }
      }
      case 'overdue_receivables_pct': {
        const [r]: Row[] = await manager.query(
          `WITH open AS (
             SELECT i."balance", COALESCE(i."due_date", (i."issued_at" AT TIME ZONE f."timezone")::date) AS due
               FROM "invoices" i JOIN "facilities" f ON f."id" = i."facility_id"
              WHERE i."tenant_id" = $1 AND i."facility_id" = $2 AND i."status" IN ('issued','partially_paid') AND i."balance" > 0
                AND $3::date <= $4::date AND i."issued_at" < (($4::date + 1)::timestamp AT TIME ZONE f."timezone"))
           SELECT COALESCE(sum("balance") FILTER (WHERE due < $4::date), 0)::text AS n, COALESCE(sum("balance"), 0)::text AS d FROM open`,
          args
        )
        return { numerator: num(r.n), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
      case 'shift_coverage_pct': {
        const [r]: Row[] = await manager.query(
          `WITH slots AS (
             SELECT t."min_staff",
                    (SELECT count(*) FROM "shift_assignments" a WHERE a."tenant_id" = t."tenant_id" AND a."template_id" = t."id" AND a."shift_date" = d::date
                        AND a."status" IN ('planned','confirmed','completed')) AS assigned
               FROM "shift_templates" t CROSS JOIN generate_series($3::date, $4::date, interval '1 day') d
              WHERE t."tenant_id" = $1 AND t."facility_id" = $2 AND t."status" = 'active' AND t."min_staff" > 0)
           SELECT COALESCE(sum(least("assigned", "min_staff")), 0)::text AS n, COALESCE(sum("min_staff"), 0)::text AS d FROM slots`,
          args
        )
        return { numerator: num(r.n), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
      case 'preventive_maintenance_compliance_pct': {
        const [r]: Row[] = await manager.query(
          `SELECT count(*) FILTER (WHERE m."status" = 'completed' AND m."completed_at" < ((m."due_on" + 1)::timestamp AT TIME ZONE f."timezone"))::text AS n, count(*)::text AS d
             FROM "maintenance_orders" m JOIN "facilities" f ON f."id" = m."facility_id"
            WHERE m."tenant_id" = $1 AND m."facility_id" = $2 AND m."order_type" = 'preventive' AND m."status" <> 'cancelled' AND m."due_on" BETWEEN $3::date AND $4::date`,
          args
        )
        return { numerator: num(r.n), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
      case 'purchase_delivery_compliance_pct': {
        const [r]: Row[] = await manager.query(
          `SELECT count(*) FILTER (WHERE p."status" = 'received' AND lr."last_at" < ((p."expected_date" + 1)::timestamp AT TIME ZONE f."timezone"))::text AS n, count(*)::text AS d
             FROM "purchase_orders" p JOIN "facilities" f ON f."id" = p."facility_id"
             LEFT JOIN LATERAL (SELECT max(r."received_at") AS last_at FROM "purchase_receipts" r WHERE r."order_id" = p."id") lr ON true
            WHERE p."tenant_id" = $1 AND p."facility_id" = $2 AND p."expected_date" BETWEEN $3::date AND $4::date
              AND p."status" IN ('approved','partially_received','received','closed')`,
          args
        )
        return { numerator: num(r.n), denominator: num(r.d), value: ratio(num(r.n), num(r.d)) }
      }
    }
  }
}
