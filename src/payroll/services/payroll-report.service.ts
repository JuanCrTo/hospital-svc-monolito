import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { SELF_VISIBLE_STATUSES } from '../constants/payroll.constants'
import { PayrollActor } from '../interfaces/payroll.interface'
import { camelize, isoDate } from '../utils/row.util'
import { PayrollParametersService } from './payroll-parameters.service'

type Row = Record<string, unknown>
const RECEIPT_NUMERIC = ['monthlySalary', 'daysPaid', 'daysUnpaid', 'totalEarned', 'totalDeductions', 'netPay', 'totalEmployerContributions', 'totalProvisions']
const LINE_NUMERIC = ['quantity', 'base', 'rate', 'amount']

/** Evita que Excel interprete una celda como fórmula (inyección CSV) y escapa comillas/separadores. */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * Colillas de pago, exportación, saldo de vacaciones y reportes de personal.
 * Los salarios son datos sensibles: toda lectura exige permiso y queda auditada. El empleado solo ve SUS colillas, y solo
 * desde que el periodo está aprobado (antes son borradores de nómina).
 */
@Injectable()
export class PayrollReportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly parametersService: PayrollParametersService
  ) {}

  // ── Colillas ─────────────────────────────────────────────────────────────

  async listReceipts(periodId: string, actor: PayrollActor): Promise<Array<Record<string, unknown>>> {
    await this.assertPeriod(periodId, actor)
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_receipts" WHERE "period_id" = $1 AND "tenant_id" = $2 ORDER BY "employee_code"', [periodId, actor.tenantId])
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_receipt',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { periodId, count: rows.length, includesSalary: true }
    })
    return rows.map(row => this.mapReceipt(row))
  }

  async findReceipt(id: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_receipts" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Payroll receipt not found')
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_receipt',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { employeeId: rows[0].employee_id, periodId: rows[0].period_id }
    })
    return this.withLines(rows[0])
  }

  /** Colillas del propio empleado (el vínculo usuario ↔ ficha sale del servidor, nunca del cliente). */
  async myReceipts(actor: PayrollActor): Promise<Array<Record<string, unknown>>> {
    const employeeId = await this.myEmployeeId(actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT r.*, p."number" AS "period_number", p."period_type", p."period_start", p."period_end", p."status" AS "period_status"
         FROM "payroll_receipts" r JOIN "payroll_periods" p ON p."id" = r."period_id"
        WHERE r."tenant_id" = $1 AND r."employee_id" = $2 AND p."status" = ANY($3) ORDER BY p."period_start" DESC`,
      [actor.tenantId, employeeId, SELF_VISIBLE_STATUSES]
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_receipt',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { self: true, employeeId, count: rows.length }
    })
    return rows.map(row => ({
      ...this.mapReceipt(row, true),
      periodNumber: row.period_number,
      periodStatus: row.period_status,
      // Fechas de calendario sin hora: evita que el cliente las corra un día por la zona horaria.
      periodStart: isoDate(row.period_start),
      periodEnd: isoDate(row.period_end)
    }))
  }

  async myReceipt(id: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const employeeId = await this.myEmployeeId(actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT r.* FROM "payroll_receipts" r JOIN "payroll_periods" p ON p."id" = r."period_id"
        WHERE r."id" = $1 AND r."tenant_id" = $2 AND r."employee_id" = $3 AND p."status" = ANY($4)`,
      [id, actor.tenantId, employeeId, SELF_VISIBLE_STATUSES]
    )
    // Ajeno o no visible todavía: 404 (no se revela si existe).
    if (!rows.length) throw new NotFoundException('Payroll receipt not found')
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_receipt',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { self: true, employeeId }
    })
    return this.withLines(rows[0], true)
  }

  private async myEmployeeId(actor: PayrollActor): Promise<string> {
    const rows: Row[] = await this.dataSource.query('SELECT "id" FROM "employees" WHERE "tenant_id" = $1 AND "user_id" = $2', [actor.tenantId, actor.userId])
    if (!rows.length) throw new NotFoundException('No employee record linked to the current user')
    return String(rows[0].id)
  }

  /** `selfView`: lo que ve el propio empleado: sin aportes del empleador ni provisiones (costos de la institución, no del empleado). */
  private async withLines(receipt: Row, selfView = false): Promise<Record<string, unknown>> {
    const lines: Row[] = await this.dataSource.query(
      `SELECT "id", "concept_code", "description", "line_type", "quantity", "base", "rate", "amount", "source" FROM "payroll_lines" WHERE "receipt_id" = $1${selfView ? ` AND "line_type" IN ('devengo', 'deduccion')` : ''}
        ORDER BY array_position(ARRAY['devengo','deduccion','aporte_empleador','provision'], "line_type"), "created_at", "concept_code"`,
      [receipt.id]
    )
    const periods: Row[] = await this.dataSource.query('SELECT "number", "period_type", "period_start", "period_end", "status" FROM "payroll_periods" WHERE "id" = $1', [receipt.period_id])
    const period = periods[0]
    return {
      ...this.mapReceipt(receipt, selfView),
      period: { number: period.number, periodType: period.period_type, periodStart: isoDate(period.period_start), periodEnd: isoDate(period.period_end), status: period.status },
      lines: lines.map(line => camelize(line, LINE_NUMERIC))
    }
  }

  private mapReceipt(row: Row, selfView = false): Record<string, unknown> {
    const out = camelize<Record<string, unknown>>(row, RECEIPT_NUMERIC)
    delete out.tenantId
    if (selfView) {
      delete out.totalEmployerContributions
      delete out.totalProvisions
    }
    return out
  }

  private async assertPeriod(periodId: string, actor: PayrollActor): Promise<Row> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_periods" WHERE "id" = $1 AND "tenant_id" = $2', [periodId, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Payroll period not found')
    return rows[0]
  }

  // ── Exportación ──────────────────────────────────────────────────────────

  async exportCsv(periodId: string, actor: PayrollActor): Promise<{ csv: string; rows: number; number: string }> {
    const period = await this.assertPeriod(periodId, actor)
    if (period.status === 'borrador') throw new ConflictException('The period has not been liquidated yet')
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_receipts" WHERE "period_id" = $1 AND "tenant_id" = $2 ORDER BY "employee_code"', [periodId, actor.tenantId])
    const header = [
      'period',
      'employee_code',
      'employee_name',
      'document',
      'position',
      'department',
      'contract_type',
      'monthly_salary',
      'days_paid',
      'total_earned',
      'total_deductions',
      'net_pay',
      'employer_contributions',
      'provisions'
    ]
    const body = rows.map(r =>
      [
        period.number,
        r.employee_code,
        r.employee_name,
        `${String(r.document_type)} ${String(r.document_number)}`,
        r.position_title,
        r.department_name,
        r.contract_type,
        r.monthly_salary,
        r.days_paid,
        r.total_earned,
        r.total_deductions,
        r.net_pay,
        r.total_employer_contributions,
        r.total_provisions
      ]
        .map(csvCell)
        .join(',')
    )
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'payroll_period',
      resourceId: periodId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { number: period.number, rows: rows.length, status: period.status }
    })
    return { csv: [header.join(','), ...body].join('\n') + '\n', rows: rows.length, number: String(period.number) }
  }

  // ── Vacaciones ───────────────────────────────────────────────────────────

  async vacationBalance(employeeId: string, asOf: string | undefined, actor: PayrollActor, self = false): Promise<Record<string, unknown>> {
    const date = asOf ?? new Date().toISOString().slice(0, 10)
    const employees: Row[] = await this.dataSource.query(
      'SELECT "id", "employee_code", "first_name", "last_name", "hire_date", "termination_date", "status" FROM "employees" WHERE "id" = $1 AND "tenant_id" = $2',
      [employeeId, actor.tenantId]
    )
    const employee = employees[0]
    if (!employee) throw new NotFoundException('Employee not found')
    const params = await this.parametersService.requireForYear(this.dataSource.manager, actor.tenantId, Number(date.slice(0, 4)), null)

    const hire = isoDate(employee.hire_date)
    const end = employee.termination_date && isoDate(employee.termination_date) < date ? isoDate(employee.termination_date) : date
    const serviceDays = end < hire ? 0 : Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${hire}T00:00:00Z`)) / 86_400_000) + 1
    const accrued = Math.round(((params.vacationDaysPerYear * serviceDays) / 365) * 100) / 100

    const novelties: Row[] = await this.dataSource.query(`SELECT "start_date", "end_date" FROM "employee_novelties" WHERE "employee_id" = $1 AND "type" = 'vacaciones'`, [employeeId])
    let taken = 0
    for (const novelty of novelties) {
      const from = isoDate(novelty.start_date)
      const to = novelty.end_date && isoDate(novelty.end_date) < date ? isoDate(novelty.end_date) : date
      taken += businessDays(from, to)
    }
    await this.auditService.record({
      action: 'READ',
      resourceType: 'vacation_balance',
      resourceId: employeeId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { self, asOf: date }
    })
    return {
      employeeId,
      employeeCode: employee.employee_code,
      employeeName: `${String(employee.first_name)} ${String(employee.last_name)}`,
      asOf: date,
      hireDate: hire,
      serviceDays,
      vacationDaysPerYear: params.vacationDaysPerYear,
      accruedDays: accrued,
      takenDays: taken,
      balanceDays: Math.round((accrued - taken) * 100) / 100,
      note: 'Días hábiles (lunes a viernes); los festivos no se descuentan.'
    }
  }

  async myVacationBalance(asOf: string | undefined, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.vacationBalance(await this.myEmployeeId(actor), asOf, actor, true)
  }

  // ── Reportes ─────────────────────────────────────────────────────────────

  /** Plantilla a una fecha: empleados no retirados, por departamento, cargo y tipo de contrato (el del contrato vigente). */
  async headcount(asOf: string | undefined, actor: PayrollActor): Promise<Record<string, unknown>> {
    const date = asOf ?? new Date().toISOString().slice(0, 10)
    const rows: Row[] = await this.dataSource.query(
      `SELECT COALESCE(d."name", 'Sin departamento') AS department,
              COALESCE(c."position_title", e."position_title") AS position,
              COALESCE(c."contract_type", 'sin_contrato') AS contract_type
         FROM "employees" e
         LEFT JOIN "employee_contracts" c ON c."employee_id" = e."id" AND c."start_date" <= $2 AND (c."end_date" IS NULL OR c."end_date" >= $2)
         LEFT JOIN "departments" d ON d."id" = COALESCE(c."department_id", e."department_id")
        WHERE e."tenant_id" = $1 AND e."hire_date" <= $2 AND (e."termination_date" IS NULL OR e."termination_date" >= $2)`,
      [actor.tenantId, date]
    )
    const group = (key: 'department' | 'position' | 'contract_type'): Array<{ key: string; count: number }> => {
      const counts = new Map<string, number>()
      for (const row of rows) counts.set(String(row[key]), (counts.get(String(row[key])) ?? 0) + 1)
      return [...counts.entries()].map(([name, count]) => ({ key: name, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    }
    await this.auditService.record({ action: 'READ', resourceType: 'payroll_report', actorUserId: actor.userId, tenantId: actor.tenantId, afterSummary: { report: 'headcount', asOf: date } })
    return { asOf: date, total: rows.length, byDepartment: group('department'), byPosition: group('position'), byContractType: group('contract_type') }
  }

  /** Costo laboral del periodo: devengado + aportes del empleador + provisiones, por departamento. */
  async laborCost(periodId: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const period = await this.assertPeriod(periodId, actor)
    if (period.status === 'borrador') throw new ConflictException('The period has not been liquidated yet')
    const rows: Row[] = await this.dataSource.query(
      `SELECT COALESCE("department_name", 'Sin departamento') AS department, count(*)::int AS employees,
              sum("total_earned") AS earned, sum("total_deductions") AS deductions, sum("net_pay") AS net,
              sum("total_employer_contributions") AS employer, sum("total_provisions") AS provisions
         FROM "payroll_receipts" WHERE "period_id" = $1 AND "tenant_id" = $2 GROUP BY 1 ORDER BY 1`,
      [periodId, actor.tenantId]
    )
    const mapped = rows.map(r => ({
      department: r.department,
      employees: Number(r.employees),
      totalEarned: Number(r.earned),
      totalDeductions: Number(r.deductions),
      netPay: Number(r.net),
      employerContributions: Number(r.employer),
      provisions: Number(r.provisions),
      laborCost: Math.round((Number(r.earned) + Number(r.employer) + Number(r.provisions)) * 100) / 100
    }))
    const total = (key: 'totalEarned' | 'totalDeductions' | 'netPay' | 'employerContributions' | 'provisions' | 'laborCost' | 'employees'): number =>
      Math.round(mapped.reduce((acc, r) => acc + r[key], 0) * 100) / 100
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_report',
      resourceId: periodId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { report: 'labor_cost', number: period.number }
    })
    return {
      periodId,
      number: period.number,
      status: period.status,
      byDepartment: mapped,
      totals: {
        employees: total('employees'),
        totalEarned: total('totalEarned'),
        totalDeductions: total('totalDeductions'),
        netPay: total('netPay'),
        employerContributions: total('employerContributions'),
        provisions: total('provisions'),
        laborCost: total('laborCost')
      }
    }
  }
}

/** Días hábiles (lunes a viernes) entre dos fechas ISO, ambas incluidas. */
function businessDays(from: string, to: string): number {
  let count = 0
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const weekday = new Date(t).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
  }
  return count
}
