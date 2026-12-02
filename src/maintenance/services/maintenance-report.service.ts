import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { MAX_EXPORT_ROWS } from '../constants/maintenance.constants'
import { RangeQueryRequestDto, UpsertSettingsRequestDto } from '../dto/request/maintenance-request.dto'
import { MaintenanceActor } from '../interfaces/maintenance.interface'
import { camelize, csvCell, isoDate } from '../utils/row.util'

type Row = Record<string, unknown>

/** Historial por equipo, indicadores, exportación CSV auditada y configuración del tope de aprobación. */
@Injectable()
export class MaintenanceReportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  private range(query: RangeQueryRequestDto): void {
    if (query.to < query.from) throw new BadRequestException('"to" debe ser igual o posterior a "from"')
    if (Date.parse(query.to) - Date.parse(query.from) > 732 * 86_400_000) throw new BadRequestException('El rango máximo es de 24 meses')
  }

  async settings(actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const [row]: Row[] = await this.dataSource.query('SELECT * FROM "maintenance_settings" WHERE "tenant_id" = $1', [actor.tenantId])
    return row ? camelize(row, ['highCostThreshold']) : { configured: false, highCostThreshold: null, preventiveGraceDays: 0 }
  }

  async upsertSettings(dto: UpsertSettingsRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    const row = await this.auditService.audited(
      async manager => {
        const [before]: Row[] = await manager.query('SELECT * FROM "maintenance_settings" WHERE "tenant_id" = $1 FOR UPDATE', [actor.tenantId])
        const [after]: Row[] = await manager.query(
          `INSERT INTO "maintenance_settings" ("tenant_id","high_cost_threshold","preventive_grace_days","updated_by") VALUES ($1,$2,$3,$4)
           ON CONFLICT ("tenant_id") DO UPDATE SET "high_cost_threshold" = EXCLUDED."high_cost_threshold", "preventive_grace_days" = EXCLUDED."preventive_grace_days", "updated_by" = EXCLUDED."updated_by", "updated_at" = now()
           RETURNING *`,
          [actor.tenantId, dto.highCostThreshold, dto.preventiveGraceDays ?? 0, actor.userId]
        )
        return { before, after }
      },
      ({ before, after }) => ({
        action: 'UPDATE',
        resourceType: 'maintenance_settings',
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before ? { highCostThreshold: before.high_cost_threshold, preventiveGraceDays: before.preventive_grace_days } : null,
        afterSummary: { highCostThreshold: after.high_cost_threshold, preventiveGraceDays: after.preventive_grace_days }
      })
    )
    return camelize(row.after, ['highCostThreshold'])
  }

  /** Historial inmutable de mantenimientos del equipo (completados y cancelados). */
  async history(equipmentId: string, actor: MaintenanceActor): Promise<Array<Record<string, unknown>>> {
    const [equipment] = await this.dataSource.query('SELECT 1 FROM "medical_equipment" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
      equipmentId,
      actor.tenantId,
      actor.facilityId
    ])
    if (!equipment) throw new NotFoundException('Equipo no encontrado en esta sede')
    const rows: Row[] = await this.dataSource.query(
      'SELECT * FROM "maintenance_history" WHERE "equipment_id" = $1 AND "tenant_id" = $2 ORDER BY "closed_at" DESC LIMIT 1000',
      [equipmentId, actor.tenantId]
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'maintenance_history',
      resourceId: equipmentId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { count: rows.length, includesCosts: true }
    })
    return rows.map(r => camelize(r, ['downtimeMinutes', 'totalCost']))
  }

  async indicators(query: RangeQueryRequestDto, actor: MaintenanceActor): Promise<Record<string, unknown>> {
    this.range(query)
    const base: unknown[] = [actor.tenantId, actor.facilityId, query.from, query.to]
    const eq = query.equipmentId ? ` AND o."equipment_id" = $5` : ''
    if (query.equipmentId) base.push(query.equipmentId)
    const [{ grace }] = await this.dataSource.query(
      `SELECT coalesce((SELECT "preventive_grace_days" FROM "maintenance_settings" WHERE "tenant_id" = $1), 0) AS grace`,
      [actor.tenantId]
    )
    const [prev] = await this.dataSource.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE o."status" = 'completed')::int AS completed,
              count(*) FILTER (WHERE o."status" = 'completed' AND o."completed_at"::date <= o."due_on" + $${base.length + 1}::int)::int AS on_time,
              count(*) FILTER (WHERE o."status" IN ('requested','scheduled','in_progress') AND o."due_on" < current_date)::int AS overdue
         FROM "maintenance_orders" o
        WHERE o."tenant_id" = $1 AND o."facility_id" = $2 AND o."order_type" = 'preventive' AND o."status" <> 'cancelled' AND o."due_on" BETWEEN $3::date AND $4::date${eq}`,
      [...base, grace]
    )
    const [corr] = await this.dataSource.query(
      `SELECT count(*)::int AS completed,
              round(avg(extract(epoch FROM (o."completed_at" - o."started_at")) / 3600.0)::numeric, 2) AS mttr_hours,
              round(avg(extract(epoch FROM (o."started_at" - o."requested_at")) / 3600.0)::numeric, 2) AS avg_response_hours,
              coalesce(sum(o."downtime_minutes"), 0)::int AS downtime_minutes
         FROM "maintenance_orders" o
        WHERE o."tenant_id" = $1 AND o."facility_id" = $2 AND o."order_type" = 'corrective' AND o."status" = 'completed' AND o."completed_at"::date BETWEEN $3::date AND $4::date${eq}`,
      base
    )
    const costs: Row[] = await this.dataSource.query(
      `SELECT e."id" AS equipment_id, e."code" AS equipment_code, e."name" AS equipment_name, count(*)::int AS orders,
              sum(o."total_cost") AS total_cost, sum(o."parts_cost") AS parts_cost, sum(o."labor_cost") AS labor_cost, sum(o."external_cost") AS external_cost,
              sum(o."total_cost") FILTER (WHERE o."order_type" = 'preventive') AS preventive_cost, sum(o."total_cost") FILTER (WHERE o."order_type" = 'corrective') AS corrective_cost,
              coalesce(sum(o."downtime_minutes"), 0)::int AS downtime_minutes
         FROM "maintenance_orders" o JOIN "medical_equipment" e ON e."id" = o."equipment_id"
        WHERE o."tenant_id" = $1 AND o."facility_id" = $2 AND o."status" = 'completed' AND o."completed_at"::date BETWEEN $3::date AND $4::date${eq}
        GROUP BY e."id", e."code", e."name" ORDER BY sum(o."total_cost") DESC, e."code"`,
      base
    )
    await this.auditService.record({
      action: 'READ',
      resourceType: 'maintenance_indicators',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { from: query.from, to: query.to, includesCosts: true }
    })
    const pct = (n: number, d: number): number | null => (d ? Math.round((n / d) * 10000) / 100 : null)
    return {
      from: query.from,
      to: query.to,
      preventive: {
        planned: prev.total,
        completed: prev.completed,
        completedOnTime: prev.on_time,
        overdueOpen: prev.overdue,
        graceDays: Number(grace),
        compliancePct: pct(prev.completed, prev.total),
        onTimeCompliancePct: pct(prev.on_time, prev.total)
      },
      corrective: {
        completed: corr.completed,
        mttrHours: corr.mttr_hours === null ? null : Number(corr.mttr_hours),
        avgResponseHours: corr.avg_response_hours === null ? null : Number(corr.avg_response_hours),
        downtimeMinutes: corr.downtime_minutes
      },
      costByEquipment: costs.map(r => camelize(r, ['totalCost', 'partsCost', 'laborCost', 'externalCost', 'preventiveCost', 'correctiveCost'])),
      totalCost: costs.reduce((sum, r) => sum + Number(r.total_cost), 0)
    }
  }

  async exportCsv(query: RangeQueryRequestDto, actor: MaintenanceActor): Promise<{ csv: string; rows: number }> {
    this.range(query)
    const params: unknown[] = [actor.tenantId, actor.facilityId, query.from, query.to]
    let eq = ''
    if (query.equipmentId) eq = ` AND o."equipment_id" = $${params.push(query.equipmentId)}`
    const rows: Row[] = await this.dataSource.query(
      `SELECT o.*, e."code" AS equipment_code, e."name" AS equipment_name FROM "maintenance_orders" o JOIN "medical_equipment" e ON e."id" = o."equipment_id"
        WHERE o."tenant_id" = $1 AND o."facility_id" = $2 AND o."requested_at" >= $3::date AND o."requested_at" < ($4::date + 1)${eq}
        ORDER BY o."requested_at", o."code" LIMIT ${MAX_EXPORT_ROWS}`,
      params
    )
    const header = [
      'code',
      'equipment_code',
      'equipment_name',
      'type',
      'priority',
      'status',
      'title',
      'requested_at',
      'due_on',
      'started_at',
      'completed_at',
      'downtime_minutes',
      'labor_cost',
      'external_cost',
      'parts_cost',
      'total_cost'
    ]
    const body = rows.map(r =>
      [
        r.code,
        r.equipment_code,
        r.equipment_name,
        r.order_type,
        r.priority,
        r.status,
        r.title,
        r.requested_at,
        isoDate(r.due_on),
        r.started_at,
        r.completed_at,
        r.downtime_minutes,
        r.labor_cost,
        r.external_cost,
        r.parts_cost,
        r.total_cost
      ]
        .map(csvCell)
        .join(',')
    )
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'maintenance_order',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { from: query.from, to: query.to, rows: rows.length, includesCosts: true }
    })
    return { csv: [header.join(','), ...body].join('\n') + '\n', rows: rows.length }
  }
}
