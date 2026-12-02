import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['service_config:read', 'Consultar los servicios habilitados, sus horarios y los módulos activos del hospital y de cada sede'],
  ['service_config:write', 'Habilitar y modificar servicios, definir horarios y activar o desactivar módulos de la plataforma']
]

/** Roles (por código) a los que se concede cada permiso al migrar; las plantillas de rol llevan lo mismo. */
const GRANTS: Record<string, string[]> = {
  tenant_admin: ['service_config:read', 'service_config:write'],
  medical_director: ['service_config:read', 'service_config:write'],
  it_security_admin: ['service_config:read'],
  quality_auditor: ['service_config:read']
}

const SERVICE_TYPES = `'outpatient','emergency','hospitalization','laboratory','pharmacy','imaging','surgery','intensive_care','rehabilitation','dental','telemedicine','other'`
const MODULES = `'appointments','clinical','emergency','hospitalization','laboratory','pharmacy','billing','claims','receivables','payroll','shifts','rooms','equipment','maintenance','suppliers','purchasing','reports','portal','pqrs','referrals'`

/**
 * Configuración de servicios y módulos:
 * - hospital_services: servicios habilitados por sede (tipo de un conjunto cerrado, código REPS opcional único por sede, capacidad, autorización,
 *   módulo de la plataforma que lo respalda). Un servicio no se borra: se inactiva con motivo obligatorio. Historial inmutable escrito por trigger.
 * - hospital_service_schedules: horario de atención por día; las franjas del mismo servicio y día no se solapan (EXCLUDE gist).
 * - module_flags: módulo activado/desactivado por hospital (facility_id NULL) o por sede, una sola fila por alcance; desactivar exige motivo.
 *   module_flag_history inmutable (lo escribe el trigger). Sin fila, el módulo está activo (valor por defecto técnico documentado).
 */
export class ServiceConfig20261119100000 implements MigrationInterface {
  name = 'ServiceConfig20261119100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist')
    await queryRunner.query(`
      CREATE TABLE "hospital_services" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "service_type" varchar(30) NOT NULL,
        "name" varchar(150) NOT NULL,
        "reps_code" varchar(20),
        "status" varchar(10) NOT NULL DEFAULT 'active',
        "status_reason" varchar(300),
        "capacity" integer,
        "requires_authorization" boolean NOT NULL DEFAULT false,
        "platform_module" varchar(30),
        "notes" varchar(500),
        "change_reason" varchar(300),
        "changed_by" uuid,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_hospital_services_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_hospital_services_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_services_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_services_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_services_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_hospital_services_type" CHECK ("service_type" IN (${SERVICE_TYPES})),
        CONSTRAINT "chk_hospital_services_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_hospital_services_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_hospital_services_reason" CHECK ("status" = 'active' OR length(btrim(coalesce("status_reason", ''))) > 0),
        CONSTRAINT "chk_hospital_services_capacity" CHECK ("capacity" IS NULL OR "capacity" >= 0),
        CONSTRAINT "chk_hospital_services_reps" CHECK ("reps_code" IS NULL OR "reps_code" ~ '^[0-9A-Za-z-]{3,20}$'),
        CONSTRAINT "chk_hospital_services_module" CHECK ("platform_module" IS NULL OR "platform_module" IN (${MODULES}))
      )
    `)
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_hospital_services_name" ON "hospital_services" ("tenant_id", "facility_id", lower(btrim("name")))'
    )
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_hospital_services_reps" ON "hospital_services" ("tenant_id", "facility_id", upper("reps_code")) WHERE "reps_code" IS NOT NULL'
    )
    await queryRunner.query('CREATE INDEX "idx_hospital_services_facility" ON "hospital_services" ("tenant_id", "facility_id", "status")')

    await queryRunner.query(`
      CREATE TABLE "hospital_service_schedules" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "weekday" smallint NOT NULL,
        "opens_at" time(0) NOT NULL,
        "closes_at" time(0) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_hospital_service_schedules_service" FOREIGN KEY ("service_id", "tenant_id") REFERENCES "hospital_services" ("id", "tenant_id") ON DELETE CASCADE,
        CONSTRAINT "chk_hospital_service_schedules_weekday" CHECK ("weekday" BETWEEN 0 AND 6),
        CONSTRAINT "chk_hospital_service_schedules_range" CHECK ("opens_at" < "closes_at"),
        CONSTRAINT "ex_hospital_service_schedules_overlap" EXCLUDE USING gist (
          "service_id" WITH =, "weekday" WITH =,
          int4range((extract(epoch FROM "opens_at") / 60)::int, (extract(epoch FROM "closes_at") / 60)::int) WITH &&
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_hospital_service_schedules_service" ON "hospital_service_schedules" ("service_id")')

    await queryRunner.query(`
      CREATE TABLE "hospital_service_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "event_type" varchar(10) NOT NULL,
        "from_status" varchar(10),
        "to_status" varchar(10),
        "snapshot" jsonb NOT NULL,
        "reason" varchar(300),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_hospital_service_history_service" FOREIGN KEY ("service_id", "tenant_id") REFERENCES "hospital_services" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_service_history_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_hospital_service_history_event" CHECK ("event_type" IN ('created','updated','status'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_hospital_service_history_service" ON "hospital_service_history" ("service_id", "changed_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_hospital_service_history_immutable" BEFORE UPDATE OR DELETE ON "hospital_service_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    await queryRunner.query(`
      CREATE TABLE "module_flags" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid,
        "module" varchar(30) NOT NULL,
        "enabled" boolean NOT NULL,
        "reason" varchar(300),
        "change_reason" varchar(300),
        "changed_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_module_flags_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_module_flags_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_module_flags_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_module_flags_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_module_flags_module" CHECK ("module" IN (${MODULES})),
        CONSTRAINT "chk_module_flags_reason" CHECK ("enabled" OR length(btrim(coalesce("reason", ''))) > 0)
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_module_flags_scope" ON "module_flags" ("tenant_id", coalesce("facility_id", '00000000-0000-0000-0000-000000000000'::uuid), "module")`
    )

    await queryRunner.query(`
      CREATE TABLE "module_flag_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "flag_id" uuid NOT NULL,
        "facility_id" uuid,
        "module" varchar(30) NOT NULL,
        "from_enabled" boolean,
        "to_enabled" boolean NOT NULL,
        "reason" varchar(300),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_module_flag_history_flag" FOREIGN KEY ("flag_id", "tenant_id") REFERENCES "module_flags" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_module_flag_history_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_module_flag_history_flag" ON "module_flag_history" ("flag_id", "changed_at")')
    await queryRunner.query('CREATE INDEX "idx_module_flag_history_tenant" ON "module_flag_history" ("tenant_id", "module", "changed_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_module_flag_history_immutable" BEFORE UPDATE OR DELETE ON "module_flag_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    for (const table of ['hospital_services', 'hospital_service_schedules', 'hospital_service_history', 'module_flags', 'module_flag_history']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Guardián del servicio ──────────────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION hospital_service_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los servicios no se eliminan (se inactivan con motivo)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'active' THEN
            RAISE EXCEPTION 'Un servicio nuevo debe iniciar activo' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."change_reason" := NULL;
          RETURN NEW;
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" THEN
          RAISE EXCEPTION 'El hospital y la sede de un servicio no pueden cambiar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF NEW."status" = 'inactive' THEN
            IF length(btrim(coalesce(NEW."change_reason", ''))) = 0 THEN
              RAISE EXCEPTION 'Inactivar un servicio exige un motivo' USING ERRCODE = 'restrict_violation';
            END IF;
            NEW."status_reason" := NEW."change_reason";
          ELSE
            NEW."status_reason" := NULL;
          END IF;
          INSERT INTO "hospital_service_history" ("tenant_id", "service_id", "event_type", "from_status", "to_status", "snapshot", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", 'status', OLD."status", NEW."status", to_jsonb(NEW) - 'change_reason' - 'changed_by', NEW."change_reason", NEW."changed_by");
        ELSIF to_jsonb(NEW) - 'change_reason' - 'changed_by' - 'updated_at' IS DISTINCT FROM to_jsonb(OLD) - 'change_reason' - 'changed_by' - 'updated_at' THEN
          INSERT INTO "hospital_service_history" ("tenant_id", "service_id", "event_type", "snapshot", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", 'updated', to_jsonb(NEW) - 'change_reason' - 'changed_by', NEW."change_reason", NEW."changed_by");
        END IF;
        NEW."change_reason" := NULL;
        NEW."changed_by" := NULL;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_hospital_service_guard" BEFORE INSERT OR UPDATE OR DELETE ON "hospital_services" FOR EACH ROW EXECUTE FUNCTION hospital_service_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION hospital_service_created_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "hospital_service_history" ("tenant_id", "service_id", "event_type", "to_status", "snapshot", "reason", "changed_by")
        VALUES (NEW."tenant_id", NEW."id", 'created', NEW."status", to_jsonb(NEW) - 'change_reason' - 'changed_by', 'Habilitación inicial', NEW."created_by");
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_hospital_service_created_log" AFTER INSERT ON "hospital_services" FOR EACH ROW EXECUTE FUNCTION hospital_service_created_log()'
    )

    // ── Guardián de las banderas de módulo ────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION module_flag_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las banderas de módulo no se eliminan (se cambia su estado con motivo)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" OR NEW."module" IS DISTINCT FROM OLD."module" THEN
            RAISE EXCEPTION 'El alcance de una bandera de módulo no puede cambiar' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."enabled" IS NOT DISTINCT FROM OLD."enabled" THEN
            RAISE EXCEPTION 'El módulo ya está en ese estado' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NOT NEW."enabled" AND length(btrim(coalesce(NEW."reason", ''))) = 0 THEN
          RAISE EXCEPTION 'Desactivar un módulo exige un motivo' USING ERRCODE = 'restrict_violation';
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_module_flag_guard" BEFORE INSERT OR UPDATE OR DELETE ON "module_flags" FOR EACH ROW EXECUTE FUNCTION module_flag_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION module_flag_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "module_flag_history" ("tenant_id", "flag_id", "facility_id", "module", "from_enabled", "to_enabled", "reason", "changed_by")
        VALUES (NEW."tenant_id", NEW."id", NEW."facility_id", NEW."module", CASE WHEN TG_OP = 'UPDATE' THEN OLD."enabled" END, NEW."enabled", NEW."reason", NEW."changed_by");
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_module_flag_log" AFTER INSERT OR UPDATE ON "module_flags" FOR EACH ROW EXECUTE FUNCTION module_flag_log()'
    )

    // ── Permisos y grants ──────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())
    for (const [roleCode, codes] of Object.entries(GRANTS)) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p WHERE r."code" = $1 AND p."code" = ANY($2) ON CONFLICT DO NOTHING`,
        [roleCode, codes]
      )
      await queryRunner.query(
        `UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
         WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id" WHERE r."code" = $1)`,
        [roleCode]
      )
    }
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "hospital_services" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "hospital_service_schedules" TO hospital_app;
          GRANT SELECT, INSERT ON "hospital_service_history" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "module_flags" TO hospital_app;
          GRANT SELECT, INSERT ON "module_flag_history" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "hospital_services" FROM hospital_app;
          REVOKE DELETE, TRUNCATE ON "module_flags" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "hospital_service_history" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "module_flag_history" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_module_flag_log" ON "module_flags"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_module_flag_guard" ON "module_flags"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_hospital_service_created_log" ON "hospital_services"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_hospital_service_guard" ON "hospital_services"')
    await queryRunner.query('DROP FUNCTION IF EXISTS module_flag_log()')
    await queryRunner.query('DROP FUNCTION IF EXISTS module_flag_guard()')
    await queryRunner.query('DROP FUNCTION IF EXISTS hospital_service_created_log()')
    await queryRunner.query('DROP FUNCTION IF EXISTS hospital_service_guard()')
    await queryRunner.query('DROP TABLE IF EXISTS "module_flag_history"')
    await queryRunner.query('DROP TABLE IF EXISTS "module_flags"')
    await queryRunner.query('DROP TABLE IF EXISTS "hospital_service_history"')
    await queryRunner.query('DROP TABLE IF EXISTS "hospital_service_schedules"')
    await queryRunner.query('DROP TABLE IF EXISTS "hospital_services"')
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
  }
}
