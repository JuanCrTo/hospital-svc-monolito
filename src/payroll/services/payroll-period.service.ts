import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { assertDifferentActor } from 'src/common/utils/separation-of-duties.util'
import {
  AMOUNT_CONCEPTS,
  ContractType,
  HOUR_CONCEPTS,
  PAYROLL_NUMBER_PADDING,
  PAYROLL_NUMBER_PREFIX,
  PAYROLL_SEQUENCE_SCOPE,
  PeriodStatus,
  PeriodType,
  SalaryType
} from '../constants/payroll.constants'
import { CreateInputRequestDto, CreatePeriodRequestDto } from '../dto/request/payroll-request.dto'
import { PayrollActor } from '../interfaces/payroll.interface'
import { AbsenceWindow, calculateReceipt } from '../utils/payroll-calculator'
import { fromCents, toCents } from '../utils/money.util'
import { camelize, isoDate, rowsOf } from '../utils/row.util'
import { PayrollParametersService } from './payroll-parameters.service'

type Row = Record<string, unknown>
const PERIOD_NUMERIC = ['employeeCount', 'totalEarned', 'totalDeductions', 'totalNet', 'totalEmployerContributions', 'totalProvisions']

// Mismo UPSERT atómico que SequenceService (su tipo de ámbito es cerrado); el número se asigna dentro de la transacción.
const NEXT_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value") VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period") DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

const daysBetween = (start: string, end: string): number => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
const addDays = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Periodos de nómina: creación, conceptos de entrada, liquidación y su flujo de estados.
 * Concurrencia: cada transición bloquea el periodo (`FOR UPDATE`) y valida el estado leído bajo ese bloqueo; la BD respalda con
 * triggers (estados, inmutabilidad, totales = suma de líneas) y CHECK de separación de funciones.
 */
@Injectable()
export class PayrollPeriodService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly parametersService: PayrollParametersService
  ) {}

  // ── Periodos ─────────────────────────────────────────────────────────────

  async create(dto: CreatePeriodRequestDto, actor: PayrollActor): Promise<Record<string, unknown>> {
    if (dto.periodEnd < dto.periodStart) throw new BadRequestException('periodEnd must be on or after periodStart')
    if (dto.periodStart.slice(0, 4) !== dto.periodEnd.slice(0, 4)) throw new BadRequestException('A payroll period cannot span two years')
    const length = daysBetween(dto.periodStart, dto.periodEnd)
    if (dto.periodType === 'mensual' && length > 31) throw new BadRequestException('A monthly period spans at most 31 days')
    if (dto.periodType === 'quincenal' && length > 16) throw new BadRequestException('A fortnightly period spans at most 16 days')

    const id = await this.auditService.audited(
      async manager => {
        const year = dto.periodStart.slice(0, 4)
        const seq: Array<{ last_value: number | string }> = await manager.query(NEXT_NUMBER_SQL, [actor.tenantId, PAYROLL_SEQUENCE_SCOPE, year])
        const number = `${PAYROLL_NUMBER_PREFIX}-${year}-${String(Number(seq[0].last_value)).padStart(PAYROLL_NUMBER_PADDING, '0')}`
        const rows: Row[] = await manager.query(
          `INSERT INTO "payroll_periods" ("tenant_id", "number", "period_type", "period_start", "period_end", "created_by")
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING "id"`,
          [actor.tenantId, number, dto.periodType, dto.periodStart, dto.periodEnd, actor.userId]
        )
        return { id: String(rows[0].id), number }
      },
      ({ id, number }) => ({
        action: 'CREATE',
        resourceType: 'payroll_period',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { number, periodType: dto.periodType, periodStart: dto.periodStart, periodEnd: dto.periodEnd }
      })
    )
    return this.load(id.id, actor, false)
  }

  async list(actor: PayrollActor): Promise<Array<Record<string, unknown>>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_periods" WHERE "tenant_id" = $1 ORDER BY "period_start" DESC, "period_type"', [actor.tenantId])
    await this.auditService.record({ action: 'READ', resourceType: 'payroll_period', actorUserId: actor.userId, tenantId: actor.tenantId, afterSummary: { count: rows.length } })
    return rows.map(row => PayrollPeriodService.map(row))
  }

  async findById(id: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.load(id, actor, true)
  }

  private async load(id: string, actor: PayrollActor, audit: boolean): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "payroll_periods" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Payroll period not found')
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'payroll_period',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { status: rows[0].status }
      })
    }
    return PayrollPeriodService.map(rows[0])
  }

  static map(row: Row): Record<string, unknown> {
    const out = camelize<Record<string, unknown>>(row, PERIOD_NUMERIC)
    out.periodStart = isoDate(row.period_start)
    out.periodEnd = isoDate(row.period_end)
    delete out.parametersSnapshot
    return out
  }

  /** Bloquea el periodo y devuelve su fila; 404 si no es del hospital. */
  private async lockPeriod(manager: EntityManager, id: string, actor: PayrollActor): Promise<Row> {
    const rows: Row[] = await manager.query('SELECT * FROM "payroll_periods" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Payroll period not found')
    return rows[0]
  }

  // ── Conceptos de entrada ─────────────────────────────────────────────────

  async addInput(periodId: string, dto: CreateInputRequestDto, actor: PayrollActor): Promise<Record<string, unknown>> {
    const isHours = dto.conceptType in HOUR_CONCEPTS
    if (!isHours && !(dto.conceptType in AMOUNT_CONCEPTS)) throw new BadRequestException('Unknown conceptType')
    if (isHours && (dto.hours === undefined || dto.amount !== undefined)) throw new BadRequestException(`${dto.conceptType} requires hours (and no amount)`)
    if (!isHours && (dto.amount === undefined || dto.hours !== undefined)) throw new BadRequestException(`${dto.conceptType} requires amount (and no hours)`)

    const created = await this.auditService.audited(
      async manager => {
        const periods: Row[] = await manager.query('SELECT * FROM "payroll_periods" WHERE "id" = $1 AND "tenant_id" = $2 FOR SHARE', [periodId, actor.tenantId])
        const period = periods[0]
        if (!period) throw new NotFoundException('Payroll period not found')
        if (period.status !== 'borrador') throw new ConflictException(`Inputs can only be registered while the period is a draft (status: ${String(period.status)})`)
        const employees: Row[] = await manager.query('SELECT 1 FROM "employees" WHERE "id" = $1 AND "tenant_id" = $2', [dto.employeeId, actor.tenantId])
        if (!employees.length) throw new NotFoundException('Employee not found')
        const contracts: Row[] = await manager.query(
          `SELECT 1 FROM "employee_contracts" WHERE "employee_id" = $1 AND "start_date" <= $3 AND ("end_date" IS NULL OR "end_date" >= $2)
              AND "contract_type" <> 'prestacion_servicios'`,
          [dto.employeeId, period.period_start, period.period_end]
        )
        if (!contracts.length) throw new ConflictException('The employee has no payable contract in this period')
        const rows: Row[] = await manager.query(
          `INSERT INTO "payroll_inputs" ("tenant_id", "period_id", "employee_id", "concept_type", "hours", "amount", "description", "created_by")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [actor.tenantId, periodId, dto.employeeId, dto.conceptType, dto.hours ?? null, dto.amount ?? null, dto.description?.trim() || null, actor.userId]
        )
        return rows[0]
      },
      row => ({
        action: 'CREATE',
        resourceType: 'payroll_input',
        resourceId: String(row.id),
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { periodId, employeeId: dto.employeeId, conceptType: dto.conceptType, hours: dto.hours ?? null, amount: dto.amount ?? null }
      })
    )
    return PayrollPeriodService.mapInput(created)
  }

  async voidInput(inputId: string, reason: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const updated = await this.auditService.audited(
      async manager => {
        const inputs: Row[] = await manager.query('SELECT * FROM "payroll_inputs" WHERE "id" = $1 AND "tenant_id" = $2', [inputId, actor.tenantId])
        if (!inputs.length) throw new NotFoundException('Payroll input not found')
        const period = await this.lockPeriod(manager, String(inputs[0].period_id), actor)
        if (period.status !== 'borrador') throw new ConflictException(`Inputs can only be voided while the period is a draft (status: ${String(period.status)})`)
        const rows: Row[] = rowsOf(await manager.query(
          `UPDATE "payroll_inputs" SET "voided_at" = now(), "voided_by" = $2, "void_reason" = $3 WHERE "id" = $1 AND "voided_at" IS NULL RETURNING *`,
          [inputId, actor.userId, reason.trim()]
        ))
        if (!rows.length) throw new ConflictException('The input is already voided')
        return rows[0]
      },
      row => ({
        action: 'UPDATE',
        resourceType: 'payroll_input',
        resourceId: inputId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { periodId: String(row.period_id), voided: true, reason }
      })
    )
    return PayrollPeriodService.mapInput(updated)
  }

  async listInputs(periodId: string, actor: PayrollActor): Promise<Array<Record<string, unknown>>> {
    await this.load(periodId, actor, false)
    const rows: Row[] = await this.dataSource.query(
      `SELECT i.*, e."employee_code", e."first_name" || ' ' || e."last_name" AS "employee_name"
         FROM "payroll_inputs" i JOIN "employees" e ON e."id" = i."employee_id" WHERE i."period_id" = $1 AND i."tenant_id" = $2 ORDER BY i."created_at"`,
      [periodId, actor.tenantId]
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_input',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { periodId, count: rows.length }
    })
    return rows.map(row => PayrollPeriodService.mapInput(row))
  }

  private static mapInput(row: Row): Record<string, unknown> {
    return camelize(row, ['hours', 'amount'])
  }

  // ── Liquidación ──────────────────────────────────────────────────────────

  /**
   * Liquida el periodo: calcula un recibo por empleado con contrato vigente y escribe recibos + líneas en UNA transacción.
   * Con el periodo bloqueado, dos liquidaciones simultáneas se serializan: la segunda encuentra el periodo ya liquidado (409).
   */
  async liquidate(periodId: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const result = await this.auditService.audited(
      async manager => {
        const period = await this.lockPeriod(manager, periodId, actor)
        if (period.status !== 'borrador') {
          throw new ConflictException(`Only a draft period can be liquidated (status: ${String(period.status)}); reopen it first to recalculate`)
        }
        const periodStart = isoDate(period.period_start)
        const periodEnd = isoDate(period.period_end)
        const periodType = period.period_type as PeriodType
        const params = await this.parametersService.requireForYear(manager, actor.tenantId, Number(periodStart.slice(0, 4)))

        // Empleados con contrato en el periodo (los de prestación de servicios no son nómina: se pagan por cuenta de cobro).
        const contracts: Row[] = await manager.query(
          `SELECT c.*, e."employee_code", e."first_name", e."last_name", e."document_type", e."document_number", e."status" AS "employee_status",
                  e."termination_date", d."name" AS "department_name"
             FROM "employee_contracts" c
             JOIN "employees" e ON e."id" = c."employee_id"
             LEFT JOIN "departments" d ON d."id" = c."department_id"
            WHERE c."tenant_id" = $1 AND c."start_date" <= $3 AND (c."end_date" IS NULL OR c."end_date" >= $2)
              AND c."contract_type" <> 'prestacion_servicios'
            ORDER BY e."employee_code"`,
          [actor.tenantId, periodStart, periodEnd]
        )
        const inputs: Row[] = await manager.query('SELECT * FROM "payroll_inputs" WHERE "period_id" = $1 AND "voided_at" IS NULL ORDER BY "created_at"', [periodId])
        const covered = new Set(contracts.map(c => String(c.employee_id)))
        const orphan = inputs.find(input => !covered.has(String(input.employee_id)))
        if (orphan) throw new ConflictException('There are inputs for an employee without a payable contract in this period; void them first')

        let receiptCount = 0
        for (const contract of contracts) {
          const employeeId = String(contract.employee_id)
          // Un empleado retirado antes del periodo no se liquida; si se retiró dentro del periodo, se paga hasta su salida.
          let endDate = contract.end_date ? isoDate(contract.end_date) : null
          if (contract.employee_status === 'retirado' && contract.termination_date) {
            const termination = isoDate(contract.termination_date)
            if (termination < periodStart) continue
            if (!endDate || termination < endDate) endDate = termination
          }
          const salaries: Row[] = await manager.query(
            'SELECT "base_salary", "effective_from" FROM "employee_contract_salaries" WHERE "contract_id" = $1 ORDER BY "effective_from"',
            [contract.id]
          )
          if (!salaries.length) throw new ConflictException(`Contract of ${String(contract.employee_code)} has no salary`)
          const absences = await this.absencesFor(manager, employeeId, periodStart, periodEnd)
          const employeeInputs = inputs
            .filter(input => String(input.employee_id) === employeeId)
            .map(input => ({
              id: String(input.id),
              conceptType: String(input.concept_type),
              hours: input.hours === null ? null : Number(input.hours),
              amountCents: input.amount === null ? null : toCents(String(input.amount))
            }))

          const calc = calculateReceipt({
            params,
            periodType,
            periodStart,
            periodEnd,
            contract: {
              contractType: contract.contract_type as ContractType,
              salaryType: contract.salary_type as SalaryType,
              startDate: isoDate(contract.start_date),
              endDate,
              arlRiskClass: Number(contract.arl_risk_class)
            },
            salaries: salaries.map(s => ({ effectiveFrom: isoDate(s.effective_from), monthlySalaryCents: toCents(String(s.base_salary)) })),
            absences,
            inputs: employeeInputs
          })
          if (calc.deductionsCents > calc.earnedCents) {
            throw new ConflictException(`Deductions exceed the earnings of employee ${String(contract.employee_code)}; adjust the inputs`)
          }

          const receipts: Row[] = await manager.query(
            `INSERT INTO "payroll_receipts" ("tenant_id", "period_id", "employee_id", "contract_id", "employee_code", "employee_name", "document_type", "document_number",
                "position_title", "department_id", "department_name", "contract_type", "salary_type", "monthly_salary", "days_paid", "days_unpaid")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING "id"`,
            [
              actor.tenantId,
              periodId,
              employeeId,
              contract.id,
              contract.employee_code,
              `${String(contract.first_name)} ${String(contract.last_name)}`,
              contract.document_type,
              contract.document_number,
              contract.position_title,
              contract.department_id,
              contract.department_name,
              contract.contract_type,
              contract.salary_type,
              fromCents(calc.monthlySalaryCents),
              calc.daysPaid,
              calc.daysUnpaid
            ]
          )
          const receiptId = String(receipts[0].id)
          for (const line of calc.lines) {
            await manager.query(
              `INSERT INTO "payroll_lines" ("tenant_id", "receipt_id", "period_id", "concept_code", "description", "line_type", "quantity", "base", "rate", "amount", "source", "input_id")
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
              [
                actor.tenantId,
                receiptId,
                periodId,
                line.conceptCode,
                line.description,
                line.lineType,
                line.quantity,
                line.baseCents === null ? null : fromCents(line.baseCents),
                line.rate,
                fromCents(line.amountCents),
                line.source,
                line.inputId
              ]
            )
          }
          receiptCount += 1
        }
        if (receiptCount === 0) throw new ConflictException('No employee has a payable contract in this period')

        // El trigger del periodo calcula los totales desde los recibos.
        const updated: Row[] = rowsOf(await manager.query(
          `UPDATE "payroll_periods" SET "status" = 'liquidada', "liquidated_by" = $2, "liquidated_at" = now(), "parameters_snapshot" = $3::jsonb, "updated_at" = now()
            WHERE "id" = $1 AND "status" = 'borrador' RETURNING *`,
          [periodId, actor.userId, JSON.stringify(params)]
        ))
        if (!updated.length) throw new ConflictException('The period changed while it was being liquidated')
        return updated[0]
      },
      row => ({
        action: 'STATE_CHANGE',
        resourceType: 'payroll_period',
        resourceId: periodId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { status: 'borrador' },
        afterSummary: {
          status: 'liquidada',
          number: row.number,
          employees: Number(row.employee_count),
          totalEarned: Number(row.total_earned),
          totalDeductions: Number(row.total_deductions),
          totalNet: Number(row.total_net)
        }
      })
    )
    return PayrollPeriodService.map(result)
  }

  /** Ausencias del empleado en el periodo según sus novedades (`employee_novelties`), clasificadas por tipo de licencia. */
  private async absencesFor(manager: EntityManager, employeeId: string, periodStart: string, periodEnd: string): Promise<AbsenceWindow[]> {
    const novelties: Row[] = await manager.query(
      `SELECT "type", "leave_type", "start_date", "end_date", "created_at" FROM "employee_novelties"
        WHERE "employee_id" = $1 AND "type" IN ('licencia','suspension','reintegro') ORDER BY "created_at"`,
      [employeeId]
    )
    const windows: AbsenceWindow[] = []
    novelties.forEach((novelty, index) => {
      if (novelty.type === 'reintegro' || !novelty.start_date) return
      const kind: AbsenceWindow['kind'] | null =
        novelty.type === 'suspension' || novelty.leave_type === 'no_remunerada'
          ? 'unpaid'
          : novelty.leave_type === 'incapacidad'
            ? 'sick'
            : novelty.leave_type === 'maternidad' || novelty.leave_type === 'paternidad'
              ? 'parental'
              : null
      if (!kind) return
      const start = isoDate(novelty.start_date)
      let end = novelty.end_date ? isoDate(novelty.end_date) : null
      if (!end) {
        // Sin fecha de fin: dura hasta el reintegro siguiente (el día anterior a su registro) o, si no hay, todo el periodo.
        const reinstatement = novelties.slice(index + 1).find(n => n.type === 'reintegro')
        end = reinstatement ? addDays(reinstatement.start_date ? isoDate(reinstatement.start_date) : isoDate(reinstatement.created_at), -1) : periodEnd
      }
      if (end < periodStart || start > periodEnd) return
      windows.push({ kind, startDate: start, endDate: end })
    })
    return windows
  }

  /** Vuelve el periodo a borrador (solo si está liquidado y no aprobado): descarta los recibos para recalcular. */
  async reopen(periodId: string, reason: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    const updated = await this.auditService.audited(
      async manager => {
        const period = await this.lockPeriod(manager, periodId, actor)
        if (period.status !== 'liquidada') throw new ConflictException(`Only a liquidated period can be reopened (status: ${String(period.status)})`)
        // El trigger deja el periodo en borrador y en cero; después se descartan líneas y recibos (solo permitido en borrador).
        const rows: Row[] = rowsOf(await manager.query(`UPDATE "payroll_periods" SET "status" = 'borrador', "updated_at" = now() WHERE "id" = $1 AND "status" = 'liquidada' RETURNING *`, [periodId]))
        await manager.query('DELETE FROM "payroll_lines" WHERE "period_id" = $1', [periodId])
        await manager.query('DELETE FROM "payroll_receipts" WHERE "period_id" = $1', [periodId])
        return { row: rows[0], previous: period }
      },
      ({ row, previous }) => ({
        action: 'STATE_CHANGE',
        resourceType: 'payroll_period',
        resourceId: periodId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { status: 'liquidada', totalNet: Number(previous.total_net) },
        afterSummary: { status: String(row.status), reason }
      })
    )
    return PayrollPeriodService.map(updated.row)
  }

  // ── Aprobación, pago y cierre ────────────────────────────────────────────

  async approve(periodId: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.transition(periodId, actor, {
      from: 'liquidada',
      to: 'aprobada',
      verb: 'approved',
      guard: period => assertDifferentActor(period.liquidated_by as string, actor.userId, 'whoever liquidated the payroll cannot approve it'),
      setSql: '"approved_by" = $2, "approved_at" = now()'
    })
  }

  async pay(periodId: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.transition(periodId, actor, {
      from: 'aprobada',
      to: 'pagada',
      verb: 'paid',
      guard: period => assertDifferentActor(period.approved_by as string, actor.userId, 'whoever approved the payroll cannot mark it as paid'),
      setSql: '"paid_by" = $2, "paid_at" = now()'
    })
  }

  async close(periodId: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.transition(periodId, actor, { from: 'pagada', to: 'cerrada', verb: 'closed', guard: () => undefined, setSql: '"closed_by" = $2, "closed_at" = now()' })
  }

  private async transition(
    periodId: string,
    actor: PayrollActor,
    step: { from: PeriodStatus; to: PeriodStatus; verb: string; guard: (period: Row) => void; setSql: string }
  ): Promise<Record<string, unknown>> {
    const updated = await this.auditService.audited(
      async manager => {
        const period = await this.lockPeriod(manager, periodId, actor)
        if (period.status !== step.from) throw new ConflictException(`Only a ${step.from} period can be ${step.verb} (status: ${String(period.status)})`)
        step.guard(period)
        // Escritura condicionada al estado leído bajo el bloqueo.
        const rows: Row[] = rowsOf(await manager.query(
          `UPDATE "payroll_periods" SET "status" = '${step.to}', ${step.setSql}, "updated_at" = now() WHERE "id" = $1 AND "status" = '${step.from}' RETURNING *`,
          [periodId, actor.userId]
        ))
        if (!rows.length) throw new ConflictException('The period changed state; reload and try again')
        return rows[0]
      },
      row => ({
        action: 'STATE_CHANGE',
        resourceType: 'payroll_period',
        resourceId: periodId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { status: step.from },
        afterSummary: { status: step.to, number: row.number, totalNet: Number(row.total_net) }
      })
    )
    return PayrollPeriodService.map(updated)
  }
}
