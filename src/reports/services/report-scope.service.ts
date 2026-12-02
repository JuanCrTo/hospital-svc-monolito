import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DEFAULT_MAX_RANGE_DAYS, REPORT_PERMISSIONS } from '../constants/report.constants'
import { ReportActor, ReportScope } from '../interfaces/report.interface'

const DAY_MS = 86_400_000

/** Valida el rango y resuelve las sedes que el usuario puede consultar (asignación activa + permiso en esa sede). */
@Injectable()
export class ReportScopeService {
  constructor(private readonly dataSource: DataSource) {}

  maxRangeDays(): number {
    const configured = Number(process.env.REPORTS_MAX_RANGE_DAYS)
    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_RANGE_DAYS
  }

  parseDate(value: string, label: string): number {
    const time = Date.parse(`${value}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
      throw new BadRequestException(`${label} no es una fecha válida (AAAA-MM-DD)`)
    }
    return time
  }

  assertRange(from: string, to: string, label = 'El rango'): void {
    const start = this.parseDate(from, 'La fecha inicial')
    const end = this.parseDate(to, 'La fecha final')
    if (end < start) throw new BadRequestException('La fecha final no puede ser anterior a la inicial')
    const days = Math.round((end - start) / DAY_MS) + 1
    if (days > this.maxRangeDays()) {
      throw new BadRequestException(`${label} abarca ${days} días y el máximo permitido es ${this.maxRangeDays()}`)
    }
  }

  /** Sedes donde el usuario tiene asignación activa y el permiso otorgado (a nivel hospital o en esa sede). */
  private async authorizedFacilities(actor: ReportActor, permission: string): Promise<string[]> {
    const rows: Array<{ facility_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT fa."facility_id"
         FROM "memberships" m
         JOIN "facility_assignments" fa ON fa."membership_id" = m."id" AND fa."status" = 'active'
         JOIN "facilities" f ON f."id" = fa."facility_id" AND f."status" = 'active' AND f."tenant_id" = m."tenant_id"
        WHERE m."user_id" = $1 AND m."tenant_id" = $2 AND m."status" = 'active'
          AND EXISTS (
            SELECT 1 FROM "membership_roles" mr
              JOIN "roles" r ON r."id" = mr."role_id" AND r."status" = 'active'
              JOIN "role_permissions" rp ON rp."role_id" = r."id"
              JOIN "permissions" p ON p."id" = rp."permission_id"
             WHERE mr."membership_id" = m."id" AND p."code" = $3 AND (mr."facility_id" IS NULL OR mr."facility_id" = fa."facility_id"))`,
      [actor.userId, actor.tenantId, permission]
    )
    return rows.map(r => r.facility_id)
  }

  async resolve(query: { from: string; to: string; facilityId?: string }, actor: ReportActor, requireMoney = false): Promise<ReportScope> {
    this.assertRange(query.from, query.to)
    const allowed = await this.authorizedFacilities(actor, REPORT_PERMISSIONS.READ)
    let facilityIds: string[]
    if (!query.facilityId) facilityIds = [actor.facilityId]
    else if (query.facilityId === 'all') facilityIds = allowed
    else facilityIds = [query.facilityId.toLowerCase()]
    if (!facilityIds.length || facilityIds.some(id => !allowed.includes(id))) {
      throw new ForbiddenException('No tiene acceso a reportes de la sede solicitada')
    }
    const moneyAllowed = new Set(await this.authorizedFacilities(actor, REPORT_PERMISSIONS.FINANCIAL))
    const includeMoney = facilityIds.every(id => moneyAllowed.has(id))
    if (requireMoney && !includeMoney) throw new ForbiddenException('Se requiere el permiso report:financial en todas las sedes consultadas')
    return { tenantId: actor.tenantId, from: query.from, to: query.to, facilityIds, includeMoney }
  }
}
