import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { int } from '../utils/number.util'

/** Usuarios, membresías (por estado, rol y sede) y sesiones activas del hospital. */
@Injectable()
export class AdminPeopleService {
  constructor(private readonly dataSource: DataSource) {}

  private static readonly SCOPED = `WITH sm AS (
    SELECT m."id", m."user_id", m."status" FROM "memberships" m
     WHERE m."tenant_id" = $1 AND ($3::boolean OR EXISTS (
       SELECT 1 FROM "facility_assignments" fa WHERE fa."membership_id" = m."id" AND fa."status" = 'active' AND fa."facility_id" = ANY($2::uuid[])))
  )`

  async users(s: DashboardScope): Promise<Json> {
    const a = [s.tenantId, s.facilityIds, s.hospitalWide]
    const W = AdminPeopleService.SCOPED
    const [memberships, users, roles, facilities, bare] = await Promise.all([
      this.dataSource.query(`${W} SELECT "status", count(*)::int AS n FROM sm GROUP BY "status"`, a),
      this.dataSource.query(
        `${W} SELECT u."status", count(DISTINCT u."id")::int AS n FROM sm JOIN "users" u ON u."id" = sm."user_id" GROUP BY u."status"`,
        a
      ),
      this.dataSource.query(
        `${W} SELECT r."code", r."name", count(DISTINCT sm."id")::int AS n
           FROM sm JOIN "membership_roles" mr ON mr."membership_id" = sm."id" JOIN "roles" r ON r."id" = mr."role_id"
          WHERE sm."status" = 'active' GROUP BY r."code", r."name" ORDER BY n DESC, r."code"`,
        a
      ),
      this.dataSource.query(
        `SELECT f."id", f."code", f."name", count(DISTINCT fa."membership_id")::int AS n
           FROM "facilities" f
           LEFT JOIN "facility_assignments" fa ON fa."facility_id" = f."id" AND fa."status" = 'active'
           LEFT JOIN "memberships" m ON m."id" = fa."membership_id" AND m."status" = 'active'
          WHERE f."tenant_id" = $1 AND ($3::boolean OR f."id" = ANY($2::uuid[])) AND (fa."id" IS NULL OR m."id" IS NOT NULL)
          GROUP BY f."id", f."code", f."name" ORDER BY f."code"`,
        a
      ),
      this.dataSource.query(
        `${W} SELECT
            count(*) FILTER (WHERE sm."status" = 'active' AND NOT EXISTS (SELECT 1 FROM "membership_roles" mr WHERE mr."membership_id" = sm."id"))::int AS no_roles,
            count(*) FILTER (WHERE sm."status" = 'active' AND NOT EXISTS (SELECT 1 FROM "facility_assignments" fa WHERE fa."membership_id" = sm."id" AND fa."status" = 'active'))::int AS no_facility
           FROM sm`,
        a
      )
    ])
    const map = (rows: Array<{ status: string; n: number }>) => Object.fromEntries(rows.map(r => [r.status, int(r.n)]))
    return {
      membershipsByStatus: map(memberships),
      usersByStatus: map(users),
      activeMembershipsByRole: roles.map((r: { code: string; name: string; n: number }) => ({
        roleCode: r.code,
        roleName: r.name,
        memberships: int(r.n)
      })),
      activeMembershipsByFacility: facilities.map((f: { id: string; code: string; name: string; n: number }) => ({
        facilityId: f.id,
        facilityCode: f.code,
        facilityName: f.name,
        memberships: int(f.n)
      })),
      activeMembershipsWithoutRoles: int(bare[0]?.no_roles),
      // Sin sede asignada solo tiene sentido contarlo con alcance de hospital completo.
      activeMembershipsWithoutFacility: s.hospitalWide ? int(bare[0]?.no_facility) : null
    }
  }

  async sessions(s: DashboardScope): Promise<Json> {
    const a = [s.tenantId, s.facilityIds, s.hospitalWide]
    const base = `FROM "refresh_tokens" rt
      WHERE rt."revoked_at" IS NULL AND rt."expires_at" > now()
        AND (rt."tenant_id" = $1 OR (rt."tenant_id" IS NULL AND $3::boolean AND EXISTS (
              SELECT 1 FROM "memberships" m WHERE m."user_id" = rt."user_id" AND m."tenant_id" = $1 AND m."status" = 'active')))
        AND ($3::boolean OR rt."facility_id" = ANY($2::uuid[]))`
    const [[total], byFacility] = await Promise.all([
      this.dataSource.query(
        `SELECT count(*)::int AS sessions, count(DISTINCT rt."user_id")::int AS users, min(rt."created_at") AS oldest, max(rt."created_at") AS newest ${base}`,
        a
      ),
      this.dataSource.query(
        `SELECT rt."facility_id", f."code", count(*)::int AS n ${base.replace('FROM "refresh_tokens" rt', 'FROM "refresh_tokens" rt LEFT JOIN "facilities" f ON f."id" = rt."facility_id"')} GROUP BY rt."facility_id", f."code" ORDER BY n DESC`,
        a
      )
    ])
    return {
      activeSessions: int(total.sessions),
      distinctUsers: int(total.users),
      oldestSessionAt: total.oldest ?? null,
      newestSessionAt: total.newest ?? null,
      byFacility: byFacility.map((r: { facility_id: string | null; code: string | null; n: number }) => ({
        facilityId: r.facility_id,
        facilityCode: r.code,
        sessions: int(r.n)
      }))
    }
  }
}
