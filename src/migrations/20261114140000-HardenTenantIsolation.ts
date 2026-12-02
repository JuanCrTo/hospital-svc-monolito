import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`
const APP_ROLE = 'hospital_app'

/**
 * Endurece el aislamiento entre hospitales:
 * 1. Triggers que impiden asignar a una membresía sedes o roles de OTRO hospital (y limpian las filas inválidas existentes).
 * 2. RLS en `prescription_lines` (única tabla clínica sin política).
 * 3. Privilegios del rol de la API (`hospital_app`, sin BYPASSRLS): CRUD en todas las tablas, sin UPDATE/DELETE
 *    en las tablas protegidas por triggers de inmutabilidad, y privilegios por defecto para tablas futuras.
 */
export class HardenTenantIsolation20261114140000 implements MigrationInterface {
  name = 'HardenTenantIsolation20261114140000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Coherencia de hospital en asignaciones de sede ─────────────
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION enforce_facility_assignment_tenant() RETURNS trigger AS $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM "memberships" m JOIN "facilities" f ON f."id" = NEW."facility_id"
          WHERE m."id" = NEW."membership_id" AND f."tenant_id" = m."tenant_id"
        ) THEN
          RAISE EXCEPTION 'facility % does not belong to the tenant of membership %', NEW."facility_id", NEW."membership_id"
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_facility_assignments_same_tenant"
      BEFORE INSERT OR UPDATE OF "membership_id", "facility_id" ON "facility_assignments"
      FOR EACH ROW EXECUTE FUNCTION enforce_facility_assignment_tenant()
    `)
    // Filas existentes que cruzan hospitales: se desactivan (no se borran, para trazabilidad).
    await queryRunner.query(`
      UPDATE "facility_assignments" fa SET "status" = 'inactive'
      FROM "memberships" m, "facilities" f
      WHERE m."id" = fa."membership_id" AND f."id" = fa."facility_id" AND f."tenant_id" <> m."tenant_id" AND fa."status" <> 'inactive'
    `)

    // ── 2. Coherencia de hospital en roles asignados ──────────────────
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION enforce_membership_role_tenant() RETURNS trigger AS $$
      DECLARE
        membership_tenant uuid;
      BEGIN
        SELECT "tenant_id" INTO membership_tenant FROM "memberships" WHERE "id" = NEW."membership_id";
        IF NOT EXISTS (SELECT 1 FROM "roles" r WHERE r."id" = NEW."role_id" AND r."tenant_id" = membership_tenant) THEN
          RAISE EXCEPTION 'role % does not belong to the tenant of membership %', NEW."role_id", NEW."membership_id"
            USING ERRCODE = 'check_violation';
        END IF;
        IF NEW."facility_id" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "facilities" f WHERE f."id" = NEW."facility_id" AND f."tenant_id" = membership_tenant
        ) THEN
          RAISE EXCEPTION 'facility % does not belong to the tenant of membership %', NEW."facility_id", NEW."membership_id"
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_membership_roles_same_tenant"
      BEFORE INSERT OR UPDATE OF "membership_id", "role_id", "facility_id" ON "membership_roles"
      FOR EACH ROW EXECUTE FUNCTION enforce_membership_role_tenant()
    `)
    // Un rol de otro hospital es una concesión de privilegios inválida: se elimina.
    await queryRunner.query(`
      DELETE FROM "membership_roles" mr
      USING "memberships" m
      WHERE m."id" = mr."membership_id"
        AND (
          NOT EXISTS (SELECT 1 FROM "roles" r WHERE r."id" = mr."role_id" AND r."tenant_id" = m."tenant_id")
          OR (mr."facility_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "facilities" f WHERE f."id" = mr."facility_id" AND f."tenant_id" = m."tenant_id"))
        )
    `)
    await queryRunner.query(`
      UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
      WHERE "id" IN (
        SELECT fa."membership_id" FROM "facility_assignments" fa
        JOIN "memberships" m ON m."id" = fa."membership_id"
        JOIN "facilities" f ON f."id" = fa."facility_id"
        WHERE f."tenant_id" <> m."tenant_id"
      )
    `)

    // ── 3. RLS en prescription_lines (vía la prescripción padre) ───────
    await queryRunner.query('ALTER TABLE "prescription_lines" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "prescription_lines_tenant_isolation" ON "prescription_lines"
      USING (EXISTS (SELECT 1 FROM "prescriptions" p WHERE p."id" = "prescription_lines"."prescription_id" AND (p."tenant_id" = ${TENANT} OR ${PLATFORM})))
      WITH CHECK (EXISTS (SELECT 1 FROM "prescriptions" p WHERE p."id" = "prescription_lines"."prescription_id" AND (p."tenant_id" = ${TENANT} OR ${PLATFORM})))
    `)

    // ── 4. Privilegios del rol de la API ───────────────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
          -- Sin contraseña: operaciones debe asignarla (ALTER ROLE ${APP_ROLE} PASSWORD '...').
          CREATE ROLE ${APP_ROLE} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
        END IF;
      END
      $$
    `)
    await queryRunner.query(`ALTER ROLE ${APP_ROLE} NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`)
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`)
    await queryRunner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`)
    await queryRunner.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`)
    await queryRunner.query(`REVOKE ALL ON "migrations" FROM ${APP_ROLE}`)
    await queryRunner.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_ROLE}`)
    await queryRunner.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${APP_ROLE}`)
    // Tablas inmutables: se retira UPDATE/DELETE según lo que bloquee su trigger "prevent_*"
    // (bit 8 = DELETE, bit 16 = UPDATE en pg_trigger.tgtype). Defensa en profundidad junto al trigger.
    await queryRunner.query(`
      DO $$
      DECLARE
        t record;
      BEGIN
        FOR t IN
          SELECT c.relname AS table_name,
                 bool_or((tg.tgtype & 16) <> 0) AS blocks_update,
                 bool_or((tg.tgtype & 8) <> 0) AS blocks_delete
          FROM pg_trigger tg
          JOIN pg_class c ON c.oid = tg.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          JOIN pg_proc p ON p.oid = tg.tgfoid
          WHERE n.nspname = 'public' AND NOT tg.tgisinternal AND p.proname LIKE 'prevent\\_%'
          GROUP BY c.relname
        LOOP
          IF t.blocks_update THEN EXECUTE format('REVOKE UPDATE ON %I FROM ${APP_ROLE}', t.table_name); END IF;
          IF t.blocks_delete THEN EXECUTE format('REVOKE DELETE ON %I FROM ${APP_ROLE}', t.table_name); END IF;
        END LOOP;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM ${APP_ROLE}`)
    await queryRunner.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM ${APP_ROLE}`)
    await queryRunner.query('DROP POLICY IF EXISTS "prescription_lines_tenant_isolation" ON "prescription_lines"')
    await queryRunner.query('ALTER TABLE "prescription_lines" DISABLE ROW LEVEL SECURITY')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_membership_roles_same_tenant" ON "membership_roles"')
    await queryRunner.query('DROP FUNCTION IF EXISTS enforce_membership_role_tenant()')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_facility_assignments_same_tenant" ON "facility_assignments"')
    await queryRunner.query('DROP FUNCTION IF EXISTS enforce_facility_assignment_tenant()')
  }
}
