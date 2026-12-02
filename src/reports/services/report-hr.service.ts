import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { Json, ReportScope } from '../interfaces/report.interface'
import { num, pct } from '../utils/csv.util'
import { args } from '../utils/sql.util'

type Row = Record<string, string | null>

/** Talento humano: cobertura de turnos, horas, horas extra/nocturnas y costo laboral (dinero y salarios solo con `report:financial`). */
@Injectable()
export class ReportHrService {
  constructor(private readonly dataSource: DataSource) {}

  async build(s: ReportScope): Promise<Json> {
    const [coverage, hours, payrollHours, labor] = await Promise.all([this.coverage(s), this.hours(s), this.payrollHours(s), this.laborCost(s)])
    return { shiftCoverage: coverage, scheduledHours: hours, payrollHours, laborCost: labor }
  }

  /** Cobertura: por cada plantilla activa con dotación mínima y cada día del rango, asignados (sin canceladas ni ausencias) contra la dotación mínima. */
  async coverage(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `WITH slots AS (
         SELECT t."id", t."min_staff", d::date AS day,
                (SELECT count(*) FROM "shift_assignments" a WHERE a."tenant_id" = t."tenant_id" AND a."template_id" = t."id" AND a."shift_date" = d::date
                    AND a."status" IN ('planned','confirmed','completed')) AS assigned
           FROM "shift_templates" t CROSS JOIN generate_series($3::date, $4::date, interval '1 day') d
          WHERE t."tenant_id" = $1 AND t."facility_id" = ANY($2::uuid[]) AND t."status" = 'active' AND t."min_staff" > 0)
       SELECT count(*)::text AS slots, COALESCE(sum("min_staff"), 0)::text AS required, COALESCE(sum(least("assigned", "min_staff")), 0)::text AS covered,
              count(*) FILTER (WHERE "assigned" >= "min_staff")::text AS full_slots FROM slots`,
      args(s)
    )
    return {
      shiftDays: Number(r.slots),
      requiredStaff: Number(r.required),
      coveredStaff: Number(r.covered),
      coveragePct: pct(Number(r.covered), Number(r.required)),
      fullyCoveredShiftDaysPct: pct(Number(r.full_slots), Number(r.slots))
    }
  }

  async hours(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT COALESCE(sum(extract(epoch FROM a."ends_at" - a."starts_at")) / 3600, 0)::text AS total,
              (COALESCE(sum(extract(epoch FROM a."ends_at" - a."starts_at")) FILTER (WHERE t."shift_type" = 'nocturno'), 0) / 3600)::text AS night_h,
              count(*) FILTER (WHERE a."status" = 'absent')::text AS absences, count(*)::text AS shifts
         FROM "shift_assignments" a LEFT JOIN "shift_templates" t ON t."id" = a."template_id"
        WHERE a."tenant_id" = $1 AND a."facility_id" = ANY($2::uuid[]) AND a."shift_date" BETWEEN $3::date AND $4::date AND a."status" IN ('planned','confirmed','completed','absent')`,
      args(s)
    )
    return { shifts: Number(r.shifts), totalHours: num(r.total), nightTemplateHours: num(r.night_h), absences: Number(r.absences) }
  }

  /** Horas extra/recargos ingresadas a la nómina en periodos que tocan el rango (empleados con sede principal en las sedes consultadas). */
  async payrollHours(s: ReportScope): Promise<Json> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT i."concept_type", sum(i."hours")::text AS hours
         FROM "payroll_inputs" i JOIN "payroll_periods" p ON p."id" = i."period_id" JOIN "employees" e ON e."id" = i."employee_id"
        WHERE i."tenant_id" = $1 AND e."primary_facility_id" = ANY($2::uuid[]) AND i."voided_at" IS NULL AND i."hours" IS NOT NULL
          AND p."period_start" <= $4::date AND p."period_end" >= $3::date
        GROUP BY i."concept_type" ORDER BY i."concept_type"`,
      args(s)
    )
    const byConcept = Object.fromEntries(rows.map(r => [r.concept_type, num(r.hours)]))
    const sum = (f: (k: string) => boolean) => num(rows.filter(r => f(String(r.concept_type))).reduce((a, r) => a + Number(r.hours), 0))
    return { byConcept, overtimeHours: sum(k => k.startsWith('hora_extra')), nightHours: sum(k => k.includes('nocturn')) }
  }

  async laborCost(s: ReportScope): Promise<Json> {
    const [r]: Row[] = await this.dataSource.query(
      `SELECT count(DISTINCT r."employee_id")::text AS employees, count(*)::text AS receipts,
              COALESCE(sum(r."total_earned"), 0)::text AS earned, COALESCE(sum(r."total_employer_contributions"), 0)::text AS contrib,
              COALESCE(sum(r."total_provisions"), 0)::text AS prov, COALESCE(sum(r."monthly_salary"), 0)::text AS salaries
         FROM "payroll_receipts" r JOIN "payroll_periods" p ON p."id" = r."period_id" JOIN "employees" e ON e."id" = r."employee_id"
        WHERE r."tenant_id" = $1 AND e."primary_facility_id" = ANY($2::uuid[]) AND p."status" IN ('aprobada','pagada','cerrada')
          AND p."period_start" <= $4::date AND p."period_end" >= $3::date`,
      args(s)
    )
    const base = { employees: Number(r.employees), receipts: Number(r.receipts) }
    if (!s.includeMoney) return base
    const earned = num(r.earned)
    const contrib = num(r.contrib)
    const prov = num(r.prov)
    return {
      ...base,
      totalEarned: earned,
      employerContributions: contrib,
      provisions: prov,
      totalCost: num(earned + contrib + prov),
      monthlySalaryBase: num(r.salaries)
    }
  }
}
