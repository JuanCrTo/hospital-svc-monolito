import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { HOSPITAL_SCOPE_REQUIRED } from '../constants/admin-dashboard.constants'
import { DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { hoursSince, int } from '../utils/number.util'

interface Queue {
  key: string
  label: string
  module: string
  table: string
  /** Condición sobre el alias `t` (el hospital y la sede se agregan solos). */
  where: string
  /** Expresión de la fecha desde la que espera la decisión. */
  since: string
  /** La tabla tiene `facility_id`; si no, la cola es del hospital completo. */
  facilityScoped: boolean
}

const QUEUES: Queue[] = [
  {
    key: 'inventory_adjustments',
    label: 'Ajustes de inventario por aprobar',
    module: 'pharmacy',
    table: 'stock_adjustment_requests',
    where: `t."status" = 'pending'`,
    since: 't."requested_at"',
    facilityScoped: true
  },
  {
    key: 'purchase_orders',
    label: 'Órdenes de compra por aprobar',
    module: 'purchasing',
    table: 'purchase_orders',
    where: `t."status" = 'pending_approval'`,
    since: 't."created_at"',
    facilityScoped: true
  },
  {
    key: 'maintenance_costs',
    label: 'Costos de mantenimiento por aprobar',
    module: 'maintenance',
    table: 'maintenance_orders',
    where: `t."status" IN ('scheduled','in_progress') AND EXISTS (
      SELECT 1 FROM "maintenance_settings" ms WHERE ms."tenant_id" = t."tenant_id" AND t."total_cost" > ms."high_cost_threshold")
      AND (t."approved_by" IS NULL OR t."approved_total" < t."total_cost")`,
    since: 't."updated_at"',
    facilityScoped: true
  },
  {
    key: 'payroll_periods',
    label: 'Periodos de nómina por aprobar',
    module: 'payroll',
    table: 'payroll_periods',
    where: `t."status" = 'liquidada'`,
    since: 'coalesce(t."liquidated_at", t."created_at")',
    facilityScoped: false
  },
  {
    key: 'shift_swaps',
    label: 'Intercambios de turno por decidir',
    module: 'shift',
    table: 'shift_swaps',
    where: `t."status" = 'accepted'`,
    since: 'coalesce(t."accepted_at", t."created_at")',
    facilityScoped: true
  },
  {
    key: 'service_authorizations',
    label: 'Autorizaciones de servicios por resolver',
    module: 'service-authorization',
    table: 'service_authorizations',
    where: `t."status" IN ('requested','in_review')`,
    since: 't."created_at"',
    facilityScoped: false
  }
]

/** Colas de pendientes de aprobación entre módulos: solo conteos y antigüedad (sin montos ni datos clínicos). */
@Injectable()
export class AdminPendingService {
  constructor(private readonly dataSource: DataSource) {}

  private async exists(table: string): Promise<boolean> {
    const [r] = await this.dataSource.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`public.${table}`])
    return r?.ok === true
  }

  private async measure(q: Queue, s: DashboardScope): Promise<Json> {
    const head = { key: q.key, label: q.label, module: q.module }
    if (!q.facilityScoped && !s.hospitalWide) return { ...head, available: false, reason: HOSPITAL_SCOPE_REQUIRED }
    if (!(await this.exists(q.table))) return { ...head, available: false, reason: 'El módulo no está instalado en esta base de datos' }
    const facility = q.facilityScoped ? 'AND ($3::boolean OR t."facility_id" = ANY($2::uuid[]))' : ''
    const [r] = await this.dataSource.query(
      `SELECT count(*)::int AS n, min(x."ts") AS oldest,
              count(*) FILTER (WHERE x."ts" < now() - interval '24 hours')::int AS over24,
              count(*) FILTER (WHERE x."ts" < now() - interval '72 hours')::int AS over72
         FROM (SELECT ${q.since} AS ts FROM "${q.table}" t WHERE t."tenant_id" = $1 AND ${q.where} ${facility}) x`,
      q.facilityScoped ? [s.tenantId, s.facilityIds, s.hospitalWide] : [s.tenantId]
    )
    return {
      ...head,
      available: true,
      pending: int(r.n),
      oldestSince: r.oldest ?? null,
      oldestAgeHours: hoursSince(r.oldest),
      over24Hours: int(r.over24),
      over72Hours: int(r.over72)
    }
  }

  async pending(s: DashboardScope): Promise<Json> {
    const queues = await Promise.all(QUEUES.map(q => this.measure(q, s)))
    const open = queues.filter(q => q.available) as Array<Json & { pending: number; over72Hours: number }>
    return {
      queues,
      totalPending: open.reduce((t, q) => t + q.pending, 0),
      totalOver72Hours: open.reduce((t, q) => t + q.over72Hours, 0)
    }
  }
}
