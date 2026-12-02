import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateContractRequestDto, SalaryChangeRequestDto, TerminateContractRequestDto } from '../dto/request/payroll-request.dto'
import { PayrollActor } from '../interfaces/payroll.interface'
import { camelize, isoDate } from '../utils/row.util'

type Row = Record<string, unknown>
const CONTRACT_NUMERIC = ['arlRiskClass', 'currentSalary']

/**
 * Contratos laborales y su historial de salarios. El salario nunca se sobrescribe: cada cambio es una versión nueva con
 * vigencia (inmutable por trigger). Un solo contrato por empleado en cada fecha lo garantiza una restricción EXCLUDE.
 * Leer contratos o salarios exige `payroll:read` y queda auditado.
 */
@Injectable()
export class EmployeeContractService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateContractRequestDto, actor: PayrollActor): Promise<Record<string, unknown>> {
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('endDate must be on or after startDate')
    if (['termino_fijo', 'aprendizaje'].includes(dto.contractType) && !dto.endDate) {
      throw new BadRequestException(`endDate is required for ${dto.contractType} contracts`)
    }
    const id = await this.auditService.audited(
      async manager => {
        // Bloquea la ficha: dos contratos del mismo empleado se crean en serie (y el EXCLUDE respalda).
        const employees: Row[] = await manager.query(
          'SELECT "id", "status", "hire_date", "position_title", "department_id" FROM "employees" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE',
          [dto.employeeId, actor.tenantId]
        )
        const employee = employees[0]
        if (!employee) throw new NotFoundException('Employee not found')
        if (employee.status === 'retirado') throw new ConflictException('Retired employee cannot receive new contracts')
        if (dto.startDate < isoDate(employee.hire_date)) throw new BadRequestException('Contract cannot start before the hire date')
        if (dto.departmentId) {
          const departments: Row[] = await manager.query('SELECT 1 FROM "departments" WHERE "id" = $1 AND "tenant_id" = $2', [dto.departmentId, actor.tenantId])
          if (!departments.length) throw new NotFoundException('Department not found')
        }
        const inserted: Row[] = await manager.query(
          `INSERT INTO "employee_contracts" ("tenant_id", "employee_id", "contract_type", "salary_type", "start_date", "end_date", "position_title", "department_id", "arl_risk_class", "created_by")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING "id"`,
          [
            actor.tenantId,
            dto.employeeId,
            dto.contractType,
            dto.salaryType,
            dto.startDate,
            dto.endDate ?? null,
            dto.positionTitle?.trim() || employee.position_title,
            dto.departmentId ?? employee.department_id ?? null,
            dto.arlRiskClass,
            actor.userId
          ]
        )
        const contractId = String(inserted[0].id)
        await manager.query(
          `INSERT INTO "employee_contract_salaries" ("tenant_id", "contract_id", "employee_id", "base_salary", "effective_from", "reason", "created_by")
           VALUES ($1, $2, $3, $4, $5, 'Salario inicial del contrato', $6)`,
          [actor.tenantId, contractId, dto.employeeId, dto.baseSalary, dto.startDate, actor.userId]
        )
        return contractId
      },
      contractId => ({
        action: 'CREATE',
        resourceType: 'employee_contract',
        resourceId: contractId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: {
          employeeId: dto.employeeId,
          contractType: dto.contractType,
          salaryType: dto.salaryType,
          startDate: dto.startDate,
          endDate: dto.endDate ?? null,
          baseSalary: dto.baseSalary
        }
      })
    )
    return this.load(id, actor, false)
  }

  async changeSalary(id: string, dto: SalaryChangeRequestDto, actor: PayrollActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const contracts: Row[] = await manager.query('SELECT * FROM "employee_contracts" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [id, actor.tenantId])
        const contract = contracts[0]
        if (!contract) throw new NotFoundException('Contract not found')
        if (contract.end_date && isoDate(contract.end_date) < dto.effectiveFrom) throw new ConflictException('The contract has already ended')
        const previous: Row[] = await manager.query(
          'SELECT "base_salary", "effective_from" FROM "employee_contract_salaries" WHERE "contract_id" = $1 ORDER BY "effective_from" DESC LIMIT 1',
          [id]
        )
        await manager.query(
          `INSERT INTO "employee_contract_salaries" ("tenant_id", "contract_id", "employee_id", "base_salary", "effective_from", "reason", "created_by")
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [actor.tenantId, id, contract.employee_id, dto.baseSalary, dto.effectiveFrom, dto.reason.trim(), actor.userId]
        )
        return previous[0]
      },
      previous => ({
        action: 'CREATE',
        resourceType: 'employee_contract_salary',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: previous ? { baseSalary: Number(previous.base_salary), effectiveFrom: isoDate(previous.effective_from) } : null,
        afterSummary: { contractId: id, baseSalary: dto.baseSalary, effectiveFrom: dto.effectiveFrom, reason: dto.reason }
      })
    )
    return this.load(id, actor, false)
  }

  async terminate(id: string, dto: TerminateContractRequestDto, actor: PayrollActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const contracts: Row[] = await manager.query('SELECT * FROM "employee_contracts" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [id, actor.tenantId])
        const contract = contracts[0]
        if (!contract) throw new NotFoundException('Contract not found')
        if (dto.endDate < isoDate(contract.start_date)) throw new BadRequestException('endDate must be on or after the contract start')
        await manager.query('UPDATE "employee_contracts" SET "end_date" = $2, "termination_reason" = $3, "updated_at" = now() WHERE "id" = $1', [
          id,
          dto.endDate,
          dto.reason.trim()
        ])
        return contract
      },
      contract => ({
        action: 'UPDATE',
        resourceType: 'employee_contract',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { endDate: contract.end_date ? isoDate(contract.end_date) : null },
        afterSummary: { endDate: dto.endDate, reason: dto.reason }
      })
    )
    return this.load(id, actor, false)
  }

  async list(employeeId: string | undefined, actor: PayrollActor): Promise<Array<Record<string, unknown>>> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT c.*, e."employee_code", e."first_name" || ' ' || e."last_name" AS "employee_name",
              (SELECT s."base_salary" FROM "employee_contract_salaries" s WHERE s."contract_id" = c."id" AND s."effective_from" <= CURRENT_DATE ORDER BY s."effective_from" DESC LIMIT 1) AS "current_salary"
         FROM "employee_contracts" c JOIN "employees" e ON e."id" = c."employee_id"
        WHERE c."tenant_id" = $1 AND ($2::uuid IS NULL OR c."employee_id" = $2)
        ORDER BY e."last_name", c."start_date" DESC`,
      [actor.tenantId, employeeId ?? null]
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'employee_contract',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { employeeId: employeeId ?? null, count: rows.length, includesSalary: true }
    })
    return rows.map(row => this.map(row))
  }

  async findById(id: string, actor: PayrollActor): Promise<Record<string, unknown>> {
    return this.load(id, actor, true)
  }

  private async load(id: string, actor: PayrollActor, audit: boolean): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT c.*, e."employee_code", e."first_name" || ' ' || e."last_name" AS "employee_name",
              (SELECT s."base_salary" FROM "employee_contract_salaries" s WHERE s."contract_id" = c."id" AND s."effective_from" <= CURRENT_DATE ORDER BY s."effective_from" DESC LIMIT 1) AS "current_salary"
         FROM "employee_contracts" c JOIN "employees" e ON e."id" = c."employee_id" WHERE c."id" = $1 AND c."tenant_id" = $2`,
      [id, actor.tenantId]
    )
    if (!rows.length) throw new NotFoundException('Contract not found')
    const salaries: Row[] = await this.dataSource.query(
      'SELECT "id", "base_salary", "effective_from", "reason", "created_by", "created_at" FROM "employee_contract_salaries" WHERE "contract_id" = $1 ORDER BY "effective_from"',
      [id]
    )
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'employee_contract',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { includesSalary: true, salaryVersions: salaries.length }
      })
    }
    return {
      ...this.map(rows[0]),
      salaryHistory: salaries.map(s => ({ ...camelize(s, ['baseSalary']), effectiveFrom: isoDate(s.effective_from) }))
    }
  }

  private map(row: Row): Record<string, unknown> {
    const out = camelize<Record<string, unknown>>(row, CONTRACT_NUMERIC)
    out.startDate = isoDate(row.start_date)
    out.endDate = row.end_date ? isoDate(row.end_date) : null
    return out
  }
}
