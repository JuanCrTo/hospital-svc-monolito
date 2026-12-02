import { BadRequestException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PARAMETER_FIELDS } from '../constants/payroll.constants'
import { UpsertPayrollParametersRequestDto } from '../dto/request/payroll-parameters-request.dto'
import { PayrollActor, PayrollParameters } from '../interfaces/payroll.interface'
import { camelToSnake } from '../utils/row.util'

type ParameterRow = Record<string, unknown>

/**
 * Parámetros de nómina por hospital y año. NO hay valores sembrados ni por defecto: los configura el hospital y deben
 * confirmarse con contabilidad/asesoría legal. Quedan bloqueados (trigger) cuando un periodo de ese año ya se liquidó.
 */
@Injectable()
export class PayrollParametersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  static fromRow(row: ParameterRow): PayrollParameters {
    const out: Record<string, number> = { year: Number(row.year) }
    for (const field of PARAMETER_FIELDS) out[field] = Number(row[camelToSnake(field)])
    return out as unknown as PayrollParameters
  }

  /** Parámetros del año con bloqueo compartido (la liquidación y su edición no se cruzan). Rechaza con un mensaje claro si faltan. */
  async requireForYear(manager: EntityManager, tenantId: string, year: number, lock: 'share' | null = 'share'): Promise<PayrollParameters> {
    const rows: ParameterRow[] = await manager.query(
      `SELECT * FROM "payroll_parameters" WHERE "tenant_id" = $1 AND "year" = $2 ${lock === 'share' ? 'FOR SHARE' : ''}`,
      [tenantId, year]
    )
    if (!rows.length) {
      throw new UnprocessableEntityException(`Payroll parameters for ${year} are not configured; set them (minimum wage, rates, surcharges) before liquidating`)
    }
    return PayrollParametersService.fromRow(rows[0])
  }

  async list(actor: PayrollActor): Promise<PayrollParameters[]> {
    const rows: ParameterRow[] = await this.dataSource.query('SELECT * FROM "payroll_parameters" WHERE "tenant_id" = $1 ORDER BY "year" DESC', [actor.tenantId])
    await this.auditService.record({ action: 'READ', resourceType: 'payroll_parameters', actorUserId: actor.userId, tenantId: actor.tenantId, afterSummary: { count: rows.length } })
    return rows.map(row => PayrollParametersService.fromRow(row))
  }

  async find(year: number, actor: PayrollActor): Promise<PayrollParameters> {
    const rows: ParameterRow[] = await this.dataSource.query('SELECT * FROM "payroll_parameters" WHERE "tenant_id" = $1 AND "year" = $2', [actor.tenantId, year])
    if (!rows.length) throw new NotFoundException(`Payroll parameters for ${year} are not configured`)
    await this.auditService.record({
      action: 'READ',
      resourceType: 'payroll_parameters',
      resourceId: String(rows[0].id),
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { year }
    })
    return PayrollParametersService.fromRow(rows[0])
  }

  async upsert(year: number, dto: UpsertPayrollParametersRequestDto, actor: PayrollActor): Promise<PayrollParameters> {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('year must be between 2000 and 2100')
    const values = PARAMETER_FIELDS.map(field => dto[field])
    const columns = PARAMETER_FIELDS.map(camelToSnake)
    const result = await this.auditService.audited(
      async manager => {
        const before: ParameterRow[] = await manager.query('SELECT * FROM "payroll_parameters" WHERE "tenant_id" = $1 AND "year" = $2 FOR UPDATE', [
          actor.tenantId,
          year
        ])
        const colList = columns.map(c => `"${c}"`).join(', ')
        const placeholders = columns.map((_, i) => `$${i + 4}`).join(', ')
        const updates = columns.map(c => `"${c}" = EXCLUDED."${c}"`).join(', ')
        const rows: ParameterRow[] = await manager.query(
          `INSERT INTO "payroll_parameters" ("tenant_id", "year", "created_by", "updated_by", ${colList})
           VALUES ($1, $2, $3, $3, ${placeholders})
           ON CONFLICT ("tenant_id", "year") DO UPDATE SET ${updates}, "updated_by" = $3, "updated_at" = now()
           RETURNING *`,
          [actor.tenantId, year, actor.userId, ...values]
        )
        return { row: rows[0], before: before[0] ? PayrollParametersService.fromRow(before[0]) : null }
      },
      ({ row, before }) => ({
        action: before ? 'UPDATE' : 'CREATE',
        resourceType: 'payroll_parameters',
        resourceId: String(row.id),
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: before ? { ...before } : null,
        afterSummary: { ...PayrollParametersService.fromRow(row) }
      })
    )
    return PayrollParametersService.fromRow(result.row)
  }
}
