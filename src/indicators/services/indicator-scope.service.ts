import { ForbiddenException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { FINANCIAL_PERMISSION, INDICATOR_PERMISSIONS } from '../constants/indicator.constants'
import { IndicatorActor } from '../interfaces/indicator.interface'

/** Resuelve las sedes que el usuario puede consultar/operar (asignación activa + permiso en esa sede). */
@Injectable()
export class IndicatorScopeService {
  constructor(private readonly dataSource: DataSource) {}

  async authorizedFacilities(actor: IndicatorActor, permission: string): Promise<string[]> {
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

  /** Sede activa por defecto; "all" = todas las autorizadas; un UUID debe estar autorizado. */
  async resolveFacilities(
    facilityId: string | undefined,
    actor: IndicatorActor,
    permission = INDICATOR_PERMISSIONS.READ as string
  ): Promise<string[]> {
    const allowed = await this.authorizedFacilities(actor, permission)
    let ids: string[]
    if (!facilityId) ids = [actor.facilityId]
    else if (facilityId === 'all') ids = allowed
    else ids = [facilityId.toLowerCase()]
    if (!ids.length || ids.some(id => !allowed.includes(id))) throw new ForbiddenException('No tiene acceso a indicadores de la sede solicitada')
    return ids
  }

  /** Sedes (entre las dadas) donde puede ver cifras financieras. */
  async moneyFacilities(actor: IndicatorActor): Promise<string[]> {
    return this.authorizedFacilities(actor, FINANCIAL_PERMISSION)
  }
}
