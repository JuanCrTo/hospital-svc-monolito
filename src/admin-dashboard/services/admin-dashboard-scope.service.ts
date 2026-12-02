import { ForbiddenException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { ADMIN_DASHBOARD_PERMISSIONS } from '../constants/admin-dashboard.constants'
import { DashboardActor, DashboardScope } from '../interfaces/admin-dashboard.interface'

/** Resuelve qué sedes puede ver el usuario: todo el hospital si el permiso está a nivel hospital; si no, solo sus sedes asignadas. */
@Injectable()
export class AdminDashboardScopeService {
  constructor(private readonly dataSource: DataSource) {}

  private async hasHospitalGrant(actor: DashboardActor): Promise<boolean> {
    const rows: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM "memberships" m
         JOIN "membership_roles" mr ON mr."membership_id" = m."id" AND mr."facility_id" IS NULL
         JOIN "roles" r ON r."id" = mr."role_id" AND r."status" = 'active'
         JOIN "role_permissions" rp ON rp."role_id" = r."id"
         JOIN "permissions" p ON p."id" = rp."permission_id" AND p."code" = $3
        WHERE m."user_id" = $1 AND m."tenant_id" = $2 AND m."status" = 'active' LIMIT 1`,
      [actor.userId, actor.tenantId, ADMIN_DASHBOARD_PERMISSIONS.READ]
    )
    return rows.length > 0
  }

  private async assignedFacilities(actor: DashboardActor): Promise<string[]> {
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
      [actor.userId, actor.tenantId, ADMIN_DASHBOARD_PERMISSIONS.READ]
    )
    return rows.map(r => r.facility_id)
  }

  async resolve(actor: DashboardActor, facilityId?: string): Promise<DashboardScope> {
    const wide = await this.hasHospitalGrant(actor)
    let allowed: string[]
    if (wide) {
      const rows: Array<{ id: string }> = await this.dataSource.query(`SELECT "id" FROM "facilities" WHERE "tenant_id" = $1`, [actor.tenantId])
      allowed = rows.map(r => r.id)
    } else {
      allowed = await this.assignedFacilities(actor)
    }
    if (!wide && allowed.length === 0) throw new ForbiddenException('No tiene acceso al dashboard administrativo en ninguna sede')
    if (!facilityId || facilityId === 'all') return { tenantId: actor.tenantId, facilityIds: allowed, hospitalWide: wide }
    const id = facilityId.toLowerCase()
    if (!allowed.includes(id)) throw new ForbiddenException('No tiene acceso al dashboard de la sede solicitada')
    return { tenantId: actor.tenantId, facilityIds: [id], hospitalWide: false }
  }
}
