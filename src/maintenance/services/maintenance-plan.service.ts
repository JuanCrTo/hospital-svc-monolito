import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreatePlanRequestDto, PlanQueryRequestDto, UpdatePlanRequestDto } from '../dto/request/maintenance-request.dto'
import { MaintenanceActor } from '../interfaces/maintenance.interface'
import { camelize, dbCode, isoDate, rethrowDb, rowsOf } from '../utils/row.util'

type Row = Record<string, unknown>
const DATE_FIELDS = ['startOn', 'lastDoneOn', 'nextDueOn']

export function mapPlan(row: Row): Record<string, unknown> {
  const plan = camelize(row)
  for (const field of DATE_FIELDS) plan[field] = isoDate(plan[field])
  return plan
}

/** Planes de mantenimiento preventivo por equipo. La próxima fecha la calcula y la avanza la BD (trigger). */
@Injectable()
export class MaintenancePlanService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  private checklist(items?: Array<{ description: string; isRequired?: boolean }>): Array<{ description: string; isRequired: boolean }> {
    return (items ?? []).map(item => {
      const description = item.description.trim()
      if (!description) throw new BadRequestException('La descripción de cada actividad del checklist es obligatoria')
      return { description, isRequired: item.isRequired ?? true }
    })
  }

  async create(dto: CreatePlanRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('El nombre es obligatorio')
    if (dto.frequencyUnit === 'months' && dto.frequencyValue > 120) throw new BadRequestException('La frecuencia máxima es de 120 meses')
    const checklist = this.checklist(dto.checklist)
    try {
      const row = await this.auditService.audited(
        async manager => {
          const [exists] = await manager.query('SELECT 1 FROM "medical_equipment" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
            dto.equipmentId,
            actor.tenantId,
            actor.facilityId
          ])
          if (!exists) throw new NotFoundException('Equipo no encontrado en esta sede')
          const [created] = await manager.query(
            `INSERT INTO "maintenance_plans" ("tenant_id","facility_id","equipment_id","name","description","frequency_unit","frequency_value","requires_downtime","supplier_id","checklist","start_on","last_done_on","next_due_on","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14) RETURNING *`,
            [
              actor.tenantId,
              actor.facilityId,
              dto.equipmentId,
              name,
              dto.description?.trim() || null,
              dto.frequencyUnit,
              dto.frequencyValue,
              dto.requiresDowntime ?? false,
              dto.supplierId ?? null,
              JSON.stringify(checklist),
              dto.startOn,
              dto.lastDoneOn ?? null,
              dto.firstDueOn ?? null,
              actor.userId
            ]
          )
          return created as Row
        },
        created => ({
          action: 'CREATE',
          resourceType: 'maintenance_plan',
          resourceId: String(created.id),
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: {
            equipmentId: dto.equipmentId,
            name,
            frequencyUnit: dto.frequencyUnit,
            frequencyValue: dto.frequencyValue,
            nextDueOn: isoDate(created.next_due_on)
          }
        })
      )
      return mapPlan(row)
    } catch (error) {
      if (dbCode(error) === '23505') throw new ConflictException('Ya existe un plan con ese nombre para el equipo')
      return rethrowDb(error)
    }
  }

  async list(query: PlanQueryRequestDto, actor: MaintenanceActor): Promise<Array<Record<string, unknown>>> {
    const params: unknown[] = [actor.tenantId, actor.facilityId]
    let where = '"tenant_id" = $1 AND "facility_id" = $2'
    if (query.equipmentId) where += ` AND "equipment_id" = $${params.push(query.equipmentId)}`
    if (query.status) where += ` AND "status" = $${params.push(query.status)}`
    if (query.dueBy) where += ` AND "status" = 'active' AND "next_due_on" <= $${params.push(query.dueBy)}`
    const rows: Row[] = await this.dataSource.query(
      `SELECT * FROM "maintenance_plans" WHERE ${where} ORDER BY "next_due_on", "name" LIMIT 500`,
      params
    )
    return rows.map(mapPlan)
  }

  async findOne(id: string, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const [row]: Row[] = await this.dataSource.query(
      'SELECT * FROM "maintenance_plans" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
      [id, actor.tenantId, actor.facilityId]
    )
    if (!row) throw new NotFoundException('Plan no encontrado')
    return mapPlan(row)
  }

  async update(id: string, dto: UpdatePlanRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const sets: string[] = []
    const params: unknown[] = []
    const add = (column: string, value: unknown, cast = ''): void => {
      sets.push(`"${column}" = $${params.push(value)}${cast}`)
    }
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new BadRequestException('El nombre no puede quedar vacío')
      add('name', dto.name.trim())
    }
    if (dto.description !== undefined) add('description', dto.description.trim() || null)
    if (dto.frequencyUnit !== undefined) add('frequency_unit', dto.frequencyUnit)
    if (dto.frequencyValue !== undefined) add('frequency_value', dto.frequencyValue)
    if (dto.requiresDowntime !== undefined) add('requires_downtime', dto.requiresDowntime)
    if (dto.supplierId !== undefined) add('supplier_id', dto.supplierId)
    if (dto.status !== undefined) add('status', dto.status)
    if (dto.checklist !== undefined) add('checklist', JSON.stringify(this.checklist(dto.checklist)), '::jsonb')
    if (!sets.length) throw new BadRequestException('No hay cambios para aplicar')
    try {
      const result = await this.auditService.audited(
        async manager => {
          const [before]: Row[] = await manager.query(
            'SELECT * FROM "maintenance_plans" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 FOR UPDATE',
            [id, actor.tenantId, actor.facilityId]
          )
          if (!before) throw new NotFoundException('Plan no encontrado')
          const [after] = rowsOf(
            await manager.query(`UPDATE "maintenance_plans" SET ${sets.join(', ')} WHERE "id" = $${params.length + 1} RETURNING *`, [...params, id])
          )
          return { before, after }
        },
        ({ before, after }) => ({
          action: 'UPDATE',
          resourceType: 'maintenance_plan',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          beforeSummary: {
            frequencyUnit: before.frequency_unit,
            frequencyValue: before.frequency_value,
            status: before.status,
            nextDueOn: isoDate(before.next_due_on)
          },
          afterSummary: {
            frequencyUnit: after.frequency_unit,
            frequencyValue: after.frequency_value,
            status: after.status,
            nextDueOn: isoDate(after.next_due_on)
          }
        })
      )
      return mapPlan(result.after)
    } catch (error) {
      return rethrowDb(error)
    }
  }
}
