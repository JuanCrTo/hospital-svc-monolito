import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['parameter:read', 'Consultar parámetros del hospital, su valor vigente, su historial y el perfil institucional'],
  ['parameter:write', 'Definir parámetros, asignar sus valores por hospital o sede y editar el perfil institucional'],
  ['parameter:approve', 'Aprobar o rechazar los cambios de parámetros sensibles propuestos por otra persona']
]

const GRANTS: Record<string, string[]> = {
  tenant_admin: ['parameter:read', 'parameter:write', 'parameter:approve']
}

/**
 * Parámetros del hospital y perfil institucional, con las reglas críticas en la BD:
 * - `parameter_definitions`: catálogo de parámetros (tipo, alcance hospital|sede, límites, patrón, opciones, sensible). El valor por
 *   defecto es NULO salvo que el hospital lo defina; ningún valor de negocio se siembra. Sin borrado; identidad y tipo inmutables.
 * - `parameter_values`: versiones inmutables del valor por hospital/sede (vigencia desde, autor, motivo). Validadas contra la
 *   definición por `parameter_value_error`; un parámetro sensible exige `approved_by` distinto de `changed_by`.
 * - `parameter_change_requests`: propuestas de cambio de parámetros sensibles (pendiente → aprobada|rechazada|cancelada).
 * - `hospital_profile` (+ historial inmutable): razón social, NIT con DV DIAN, código REPS, representante, dirección, zona horaria IANA.
 */
export class HospitalParameters20261119120000 implements MigrationInterface {
  name = 'HospitalParameters20261119120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "parameter_definitions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(80) NOT NULL,
        "name" varchar(200) NOT NULL,
        "description" varchar(1000),
        "value_type" varchar(10) NOT NULL,
        "scope" varchar(10) NOT NULL DEFAULT 'hospital',
        "is_sensitive" boolean NOT NULL DEFAULT false,
        "default_value" jsonb,
        "min_value" numeric(20,6),
        "max_value" numeric(20,6),
        "pattern" varchar(300),
        "options" jsonb,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_parameter_definitions_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "uq_parameter_definitions_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_parameter_definitions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_definitions_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_parameter_definitions_code" CHECK ("code" ~ '^[a-z][a-z0-9_.]{2,79}$'),
        CONSTRAINT "chk_parameter_definitions_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_parameter_definitions_type" CHECK ("value_type" IN ('string','int','decimal','bool','enum','json')),
        CONSTRAINT "chk_parameter_definitions_scope" CHECK ("scope" IN ('hospital','facility')),
        CONSTRAINT "chk_parameter_definitions_options" CHECK (
          ("value_type" = 'enum') = ("options" IS NOT NULL)
          AND ("options" IS NULL OR (jsonb_typeof("options") = 'array' AND jsonb_array_length("options") > 0))),
        CONSTRAINT "chk_parameter_definitions_limits" CHECK (
          ("min_value" IS NULL AND "max_value" IS NULL) OR "value_type" IN ('int','decimal')),
        CONSTRAINT "chk_parameter_definitions_range" CHECK ("min_value" IS NULL OR "max_value" IS NULL OR "min_value" <= "max_value"),
        CONSTRAINT "chk_parameter_definitions_pattern" CHECK ("pattern" IS NULL OR "value_type" = 'string')
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_parameter_definitions_tenant_active" ON "parameter_definitions" ("tenant_id", "is_active", "code")')

    await queryRunner.query(`
      CREATE TABLE "parameter_values" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "definition_id" uuid NOT NULL,
        "facility_id" uuid,
        "version" integer NOT NULL,
        "value" jsonb NOT NULL,
        "effective_from" timestamptz NOT NULL DEFAULT clock_timestamp(),
        "reason" varchar(500) NOT NULL,
        "changed_by" uuid NOT NULL,
        "approved_by" uuid,
        "change_request_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_parameter_values_definition" FOREIGN KEY ("definition_id", "tenant_id") REFERENCES "parameter_definitions" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_values_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_values_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_values_approved_by" FOREIGN KEY ("approved_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_parameter_values_reason" CHECK (length(btrim("reason")) > 0),
        CONSTRAINT "chk_parameter_values_approver" CHECK ("approved_by" IS NULL OR "approved_by" <> "changed_by")
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_parameter_values_version" ON "parameter_values" ("definition_id", COALESCE("facility_id", '00000000-0000-0000-0000-000000000000'::uuid), "version")`
    )
    await queryRunner.query(
      `CREATE INDEX "idx_parameter_values_resolve" ON "parameter_values" ("definition_id", "facility_id", "effective_from" DESC)`
    )
    await queryRunner.query(`
      CREATE TABLE "parameter_change_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "definition_id" uuid NOT NULL,
        "facility_id" uuid,
        "proposed_value" jsonb NOT NULL,
        "effective_from" timestamptz,
        "reason" varchar(500) NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'pending',
        "requested_by" uuid NOT NULL,
        "requested_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        "decided_by" uuid,
        "decided_at" timestamptz,
        "decision_note" varchar(500),
        CONSTRAINT "fk_parameter_change_requests_definition" FOREIGN KEY ("definition_id", "tenant_id") REFERENCES "parameter_definitions" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_change_requests_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_change_requests_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_parameter_change_requests_decided_by" FOREIGN KEY ("decided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_parameter_change_requests_status" CHECK ("status" IN ('pending','approved','rejected','cancelled')),
        CONSTRAINT "chk_parameter_change_requests_reason" CHECK (length(btrim("reason")) > 0),
        CONSTRAINT "chk_parameter_change_requests_decision" CHECK (
          ("status" = 'pending' AND "decided_by" IS NULL AND "decided_at" IS NULL)
          OR ("status" = 'approved' AND "decided_by" IS NOT NULL AND "decided_by" <> "requested_by" AND "decided_at" IS NOT NULL)
          OR ("status" = 'rejected' AND "decided_by" IS NOT NULL AND "decided_by" <> "requested_by" AND "decided_at" IS NOT NULL
              AND length(btrim(coalesce("decision_note", ''))) > 0)
          OR ("status" = 'cancelled' AND "decided_by" = "requested_by" AND "decided_at" IS NOT NULL))
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_parameter_change_requests_pending" ON "parameter_change_requests" ("definition_id", COALESCE("facility_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "status" = 'pending'`
    )
    await queryRunner.query(
      'CREATE INDEX "idx_parameter_change_requests_tenant_status" ON "parameter_change_requests" ("tenant_id", "status", "requested_at")'
    )
    await queryRunner.query(
      `ALTER TABLE "parameter_values" ADD CONSTRAINT "fk_parameter_values_request" FOREIGN KEY ("change_request_id") REFERENCES "parameter_change_requests" ("id") ON DELETE RESTRICT`
    )

    await queryRunner.query(`
      CREATE TABLE "hospital_profile" (
        "tenant_id" uuid PRIMARY KEY,
        "legal_name" varchar(200) NOT NULL,
        "trade_name" varchar(200),
        "nit" varchar(15) NOT NULL,
        "nit_dv" char(1) NOT NULL,
        "reps_code" varchar(12) NOT NULL,
        "legal_representative" varchar(200) NOT NULL,
        "address" varchar(300) NOT NULL,
        "city" varchar(100),
        "phone" varchar(20) NOT NULL,
        "email" varchar(200),
        "timezone" varchar(64) NOT NULL,
        "version" integer NOT NULL DEFAULT 1,
        "change_reason" varchar(500) NOT NULL,
        "updated_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_hospital_profile_nit" UNIQUE ("nit"),
        CONSTRAINT "fk_hospital_profile_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_profile_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_hospital_profile_name" CHECK (length(btrim("legal_name")) > 0 AND length(btrim("legal_representative")) > 0 AND length(btrim("address")) > 0),
        CONSTRAINT "chk_hospital_profile_nit_dv" CHECK ("nit_dv" = supplier_nit_dv("nit")),
        CONSTRAINT "chk_hospital_profile_reps" CHECK ("reps_code" ~ '^[0-9]{10,12}$'),
        CONSTRAINT "chk_hospital_profile_phone" CHECK ("phone" ~ '^[0-9+() -]{7,20}$'),
        CONSTRAINT "chk_hospital_profile_email" CHECK ("email" IS NULL OR "email" ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'),
        CONSTRAINT "chk_hospital_profile_reason" CHECK (length(btrim("change_reason")) > 0)
      )
    `)
    await queryRunner.query(`
      CREATE TABLE "hospital_profile_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "version" integer NOT NULL,
        "legal_name" varchar(200) NOT NULL,
        "trade_name" varchar(200),
        "nit" varchar(15) NOT NULL,
        "nit_dv" char(1) NOT NULL,
        "reps_code" varchar(12) NOT NULL,
        "legal_representative" varchar(200) NOT NULL,
        "address" varchar(300) NOT NULL,
        "city" varchar(100),
        "phone" varchar(20) NOT NULL,
        "email" varchar(200),
        "timezone" varchar(64) NOT NULL,
        "reason" varchar(500) NOT NULL,
        "changed_by" uuid NOT NULL,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_hospital_profile_history_version" UNIQUE ("tenant_id", "version"),
        CONSTRAINT "fk_hospital_profile_history_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_hospital_profile_history_user" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `)

    for (const table of ['parameter_values', 'hospital_profile_history']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION prevent_modification()`
      )
    }
    for (const table of ['parameter_definitions', 'parameter_values', 'parameter_change_requests', 'hospital_profile', 'hospital_profile_history']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Validación de un valor contra su definición (devuelve el error en español o NULL) ──
    await queryRunner.query(`
      CREATE FUNCTION parameter_value_error(d parameter_definitions, v jsonb) RETURNS text LANGUAGE plpgsql STABLE AS $$
      DECLARE n numeric;
      BEGIN
        IF v IS NULL OR jsonb_typeof(v) = 'null' THEN RETURN 'El valor no puede ser nulo'; END IF;
        IF d."value_type" = 'string' THEN
          IF jsonb_typeof(v) <> 'string' THEN RETURN 'El valor debe ser texto'; END IF;
          IF length(btrim(v #>> '{}')) = 0 OR length(v #>> '{}') > 2000 THEN RETURN 'El texto debe tener entre 1 y 2000 caracteres'; END IF;
          IF d."pattern" IS NOT NULL AND (v #>> '{}') !~ d."pattern" THEN RETURN 'El valor no cumple el patrón definido'; END IF;
        ELSIF d."value_type" IN ('int','decimal') THEN
          IF jsonb_typeof(v) <> 'number' THEN RETURN 'El valor debe ser numérico'; END IF;
          n := (v #>> '{}')::numeric;
          IF d."value_type" = 'int' AND n <> trunc(n) THEN RETURN 'El valor debe ser un número entero'; END IF;
          IF d."min_value" IS NOT NULL AND n < d."min_value" THEN RETURN format('El valor es menor que el mínimo permitido (%s)', d."min_value"::float8); END IF;
          IF d."max_value" IS NOT NULL AND n > d."max_value" THEN RETURN format('El valor es mayor que el máximo permitido (%s)', d."max_value"::float8); END IF;
        ELSIF d."value_type" = 'bool' THEN
          IF jsonb_typeof(v) <> 'boolean' THEN RETURN 'El valor debe ser verdadero o falso'; END IF;
        ELSIF d."value_type" = 'enum' THEN
          IF jsonb_typeof(v) <> 'string' OR NOT (d."options" @> to_jsonb(v #>> '{}')) THEN RETURN 'El valor no está entre las opciones permitidas'; END IF;
        ELSIF d."value_type" = 'json' THEN
          IF jsonb_typeof(v) NOT IN ('object','array') THEN RETURN 'El valor debe ser un objeto o una lista JSON'; END IF;
          IF length(v::text) > 20000 THEN RETURN 'El JSON excede el tamaño máximo permitido'; END IF;
        END IF;
        RETURN NULL;
      END $$
    `)

    await queryRunner.query(`
      CREATE FUNCTION parameter_definitions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE err text;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Un parámetro no se elimina; desactívelo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."pattern" IS NOT NULL THEN
          BEGIN
            PERFORM '' ~ NEW."pattern";
          EXCEPTION WHEN invalid_regular_expression THEN
            RAISE EXCEPTION 'El patrón del parámetro no es una expresión regular válida' USING ERRCODE = 'restrict_violation';
          END;
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code"
             OR NEW."value_type" IS DISTINCT FROM OLD."value_type" OR NEW."scope" IS DISTINCT FROM OLD."scope" THEN
            RAISE EXCEPTION 'El código, el tipo y el alcance de un parámetro no se pueden modificar' USING ERRCODE = 'restrict_violation';
          END IF;
          IF (NEW."is_sensitive" IS DISTINCT FROM OLD."is_sensitive" OR NEW."min_value" IS DISTINCT FROM OLD."min_value"
              OR NEW."max_value" IS DISTINCT FROM OLD."max_value" OR NEW."pattern" IS DISTINCT FROM OLD."pattern"
              OR NEW."options" IS DISTINCT FROM OLD."options")
             AND EXISTS (SELECT 1 FROM "parameter_values" v WHERE v."definition_id" = OLD."id") THEN
            RAISE EXCEPTION 'Con valores ya asignados no se pueden cambiar la sensibilidad ni las validaciones del parámetro' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."updated_at" := now();
        END IF;
        IF NEW."default_value" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."default_value" IS DISTINCT FROM OLD."default_value") THEN
          err := parameter_value_error(NEW, NEW."default_value");
          IF err IS NOT NULL THEN
            RAISE EXCEPTION 'Valor por defecto inválido: %', err USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_parameter_definitions_guard" BEFORE INSERT OR UPDATE OR DELETE ON "parameter_definitions" FOR EACH ROW EXECUTE FUNCTION parameter_definitions_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION parameter_values_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE d parameter_definitions; err text; prev record;
      BEGIN
        SELECT * INTO d FROM "parameter_definitions" WHERE "id" = NEW."definition_id" AND "tenant_id" = NEW."tenant_id" FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'El parámetro no existe' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT d."is_active" THEN
          RAISE EXCEPTION 'El parámetro % está inactivo', d."code" USING ERRCODE = 'restrict_violation';
        END IF;
        IF d."scope" = 'hospital' AND NEW."facility_id" IS NOT NULL THEN
          RAISE EXCEPTION 'El parámetro % es de alcance hospital y no admite valor por sede', d."code" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."facility_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "facilities" f WHERE f."id" = NEW."facility_id" AND f."tenant_id" = NEW."tenant_id") THEN
          RAISE EXCEPTION 'La sede no pertenece a este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        err := parameter_value_error(d, NEW."value");
        IF err IS NOT NULL THEN
          RAISE EXCEPTION '%', err USING ERRCODE = 'restrict_violation';
        END IF;
        IF d."is_sensitive" AND (NEW."approved_by" IS NULL OR NEW."approved_by" = NEW."changed_by") THEN
          RAISE EXCEPTION 'El cambio de un parámetro sensible exige la aprobación de una segunda persona' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT "version", "effective_from", "value" INTO prev FROM "parameter_values"
          WHERE "definition_id" = NEW."definition_id" AND "facility_id" IS NOT DISTINCT FROM NEW."facility_id"
          ORDER BY "version" DESC LIMIT 1;
        NEW."version" := COALESCE(prev."version", 0) + 1;
        IF prev."version" IS NOT NULL THEN
          IF prev."value" = NEW."value" THEN
            RAISE EXCEPTION 'El valor es igual al vigente; no hay cambio que registrar' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."effective_from" <= prev."effective_from" THEN
            RAISE EXCEPTION 'La vigencia debe ser posterior a la del valor anterior' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NEW."effective_from" < clock_timestamp() - interval '1 minute' THEN
          RAISE EXCEPTION 'La vigencia no puede estar en el pasado' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_parameter_values_guard" BEFORE INSERT ON "parameter_values" FOR EACH ROW EXECUTE FUNCTION parameter_values_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION parameter_change_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE d parameter_definitions; err text;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las solicitudes de cambio no se eliminan' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          SELECT * INTO d FROM "parameter_definitions" WHERE "id" = NEW."definition_id" AND "tenant_id" = NEW."tenant_id";
          IF NOT FOUND THEN
            RAISE EXCEPTION 'El parámetro no existe' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NOT d."is_sensitive" THEN
            RAISE EXCEPTION 'Solo los parámetros sensibles pasan por solicitud de cambio' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" <> 'pending' THEN
            RAISE EXCEPTION 'Una solicitud nueva debe quedar pendiente' USING ERRCODE = 'restrict_violation';
          END IF;
          IF d."scope" = 'hospital' AND NEW."facility_id" IS NOT NULL THEN
            RAISE EXCEPTION 'El parámetro % es de alcance hospital y no admite valor por sede', d."code" USING ERRCODE = 'restrict_violation';
          END IF;
          err := parameter_value_error(d, NEW."proposed_value");
          IF err IS NOT NULL THEN
            RAISE EXCEPTION '%', err USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF OLD."status" <> 'pending' THEN
          RAISE EXCEPTION 'La solicitud ya fue resuelta (%) y no puede cambiar', OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."definition_id" IS DISTINCT FROM OLD."definition_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" OR NEW."proposed_value" IS DISTINCT FROM OLD."proposed_value"
           OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from" OR NEW."reason" IS DISTINCT FROM OLD."reason"
           OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by" OR NEW."requested_at" IS DISTINCT FROM OLD."requested_at" THEN
          RAISE EXCEPTION 'Una solicitud de cambio no se modifica; solo se resuelve' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_parameter_change_requests_guard" BEFORE INSERT OR UPDATE OR DELETE ON "parameter_change_requests" FOR EACH ROW EXECUTE FUNCTION parameter_change_requests_guard()'
    )

    // ── Perfil institucional ──
    await queryRunner.query(`
      CREATE FUNCTION hospital_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'El perfil institucional no se elimina' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = NEW."timezone" AND (z.name LIKE '%/%' OR z.name = 'UTC')) THEN
          RAISE EXCEPTION 'Zona horaria no válida: debe ser un identificador IANA (p. ej. America/Bogota)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          NEW."version" := 1;
        ELSE
          IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" THEN
            RAISE EXCEPTION 'El perfil no puede cambiar de hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."change_reason" IS NOT DISTINCT FROM OLD."change_reason" THEN
            RAISE EXCEPTION 'Todo cambio del perfil exige un motivo nuevo' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."version" := OLD."version" + 1;
          NEW."updated_at" := now();
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_hospital_profile_guard" BEFORE INSERT OR UPDATE OR DELETE ON "hospital_profile" FOR EACH ROW EXECUTE FUNCTION hospital_profile_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION hospital_profile_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "hospital_profile_history" ("tenant_id","version","legal_name","trade_name","nit","nit_dv","reps_code","legal_representative",
                                                "address","city","phone","email","timezone","reason","changed_by")
        VALUES (NEW."tenant_id", NEW."version", NEW."legal_name", NEW."trade_name", NEW."nit", NEW."nit_dv", NEW."reps_code", NEW."legal_representative",
                NEW."address", NEW."city", NEW."phone", NEW."email", NEW."timezone", NEW."change_reason", NEW."updated_by");
        RETURN NULL;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_hospital_profile_log" AFTER INSERT OR UPDATE ON "hospital_profile" FOR EACH ROW EXECUTE FUNCTION hospital_profile_log()'
    )

    const values = PERMISSIONS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ')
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
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "parameter_definitions", "parameter_change_requests", "hospital_profile" TO hospital_app;
          GRANT SELECT, INSERT ON "parameter_values", "hospital_profile_history" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "parameter_definitions", "parameter_change_requests", "hospital_profile" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "parameter_values", "hospital_profile_history" FROM hospital_app;
        END IF;
      END $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    for (const table of ['hospital_profile_history', 'hospital_profile', 'parameter_values', 'parameter_change_requests', 'parameter_definitions']) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}" CASCADE`)
    }
    for (const fn of [
      'hospital_profile_log()',
      'hospital_profile_guard()',
      'parameter_change_requests_guard()',
      'parameter_values_guard()',
      'parameter_definitions_guard()',
      'parameter_value_error(parameter_definitions, jsonb)'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
  }
}
