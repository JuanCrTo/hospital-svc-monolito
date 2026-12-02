import { MigrationInterface, QueryRunner } from 'typeorm'

const PERMISSIONS: Array<[string, string]> = [
  [
    'admin_dashboard:read',
    'Consultar el dashboard administrativo (usuarios, sesiones, seguridad, integridad de auditoría, pendientes, uso y salud); lecturas auditadas, sin datos clínicos ni dinero'
  ]
]

const INDEXES: Array<[string, string]> = [
  ['idx_admin_dash_refresh_active', `ON "refresh_tokens" ("tenant_id", "facility_id") WHERE "revoked_at" IS NULL`],
  ['idx_admin_dash_audit_resource', `ON "audit_logs" ("tenant_id", "resource_type", "timestamp")`]
]

/** Permiso, índices y un resumen de migraciones que la API (privilegios mínimos) no puede leer directamente. */
export class AdminDashboard20261119300000 implements MigrationInterface {
  name = 'AdminDashboard20261119300000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, def] of INDEXES) await queryRunner.query(`CREATE INDEX IF NOT EXISTS "${name}" ${def}`)
    const values = PERMISSIONS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())
    // Solo expone cuántas migraciones hay y cuál es la última: ningún dato de hospitales.
    await queryRunner.query(`
      CREATE FUNCTION admin_dashboard_migration_status()
      RETURNS TABLE (applied bigint, latest_name text, latest_at bigint)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT count(*), (array_agg(m."name" ORDER BY m."timestamp" DESC))[1], max(m."timestamp") FROM "migrations" m
      $$
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        REVOKE ALL ON FUNCTION admin_dashboard_migration_status() FROM PUBLIC;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT EXECUTE ON FUNCTION admin_dashboard_migration_status() TO hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP FUNCTION IF EXISTS admin_dashboard_migration_status()')
    const codes = PERMISSIONS.map(([c]) => c)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    for (const [name] of INDEXES) await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`)
  }
}
