import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['equipment:read', 'Consultar la hoja de vida de los equipos médicos, sus calibraciones y alertas'],
  ['equipment:write', 'Registrar y modificar equipos médicos, ubicarlos, trasladarlos y registrar calibraciones'],
  ['equipment:decommission', 'Dar de baja equipos médicos (estado final, con motivo)']
]

/** Roles (por código) a los que se concede cada permiso al migrar; las plantillas de rol llevan lo mismo. */
const GRANTS: Record<string, string[]> = {
  tenant_admin: ['equipment:read', 'equipment:write', 'equipment:decommission'],
  it_security_admin: ['equipment:read'],
  medical_director: ['equipment:read', 'equipment:write', 'equipment:decommission'],
  head_nurse: ['equipment:read', 'equipment:write'],
  physician: ['equipment:read'],
  nurse: ['equipment:read'],
  quality_auditor: ['equipment:read']
}

const CATEGORIES = `'diagnostic_imaging','life_support','monitoring','laboratory','surgical','therapeutic','sterilization','rehabilitation','dental','general','it_support','other'`

/**
 * Equipos médicos (hoja de vida), con las reglas críticas en la BD:
 * - Código EQ-000001 por hospital (contador transaccional, sin saltos por concurrencia) y marca+modelo+serie únicos por hospital.
 * - Máquina de estados: active ↔ in_maintenance, active|in_maintenance ↔ out_of_service (active), cualquiera → decommissioned (FINAL, con motivo;
 *   después la fila no cambia nunca). Fuera de servicio y baja exigen motivo.
 * - Historial inmutable de creación, estados, ubicación y traslados entre sedes (lo escribe el trigger; el motivo es obligatorio en traslados).
 * - Un equipo solo se traslada si está activo o fuera de servicio; el consultorio debe ser de la misma sede (FK compuesta).
 * - Calibraciones/certificaciones append-only con vencimiento (no se registran sobre equipos dados de baja).
 * - Depreciación lineal: se calcula con los datos del equipo; no hay parámetros sembrados.
 */
export class MedicalEquipment20261118100000 implements MigrationInterface {
  name = 'MedicalEquipment20261118100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "medical_equipment" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "code" varchar(20) NOT NULL DEFAULT '',
        "name" varchar(200) NOT NULL,
        "brand" varchar(100) NOT NULL,
        "model" varchar(100) NOT NULL,
        "serial_number" varchar(100) NOT NULL,
        "category" varchar(30) NOT NULL,
        "risk_class" varchar(5) NOT NULL,
        "room_id" uuid,
        "location_notes" varchar(200),
        "acquisition_date" date NOT NULL,
        "warranty_until" date,
        "useful_life_months" smallint NOT NULL,
        "acquisition_cost" numeric(14,2) NOT NULL,
        "residual_value" numeric(14,2) NOT NULL DEFAULT 0,
        "supplier_id" uuid,
        "supplier_name" varchar(200),
        "notes" varchar(1000),
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "status_reason" varchar(300),
        "status_changed_at" timestamptz NOT NULL DEFAULT now(),
        "change_reason" varchar(300),
        "changed_by" uuid,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_medical_equipment_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "uq_medical_equipment_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_medical_equipment_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_equipment_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_equipment_room" FOREIGN KEY ("room_id", "tenant_id", "facility_id") REFERENCES "rooms" ("id", "tenant_id", "facility_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_equipment_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_medical_equipment_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_medical_equipment_name" CHECK (length(btrim("name")) > 0 AND length(btrim("brand")) > 0 AND length(btrim("model")) > 0 AND length(btrim("serial_number")) > 0),
        CONSTRAINT "chk_medical_equipment_category" CHECK ("category" IN (${CATEGORIES})),
        CONSTRAINT "chk_medical_equipment_risk" CHECK ("risk_class" IN ('I','IIa','IIb','III')),
        CONSTRAINT "chk_medical_equipment_status" CHECK ("status" IN ('active','in_maintenance','out_of_service','decommissioned')),
        CONSTRAINT "chk_medical_equipment_life" CHECK ("useful_life_months" BETWEEN 1 AND 600),
        CONSTRAINT "chk_medical_equipment_cost" CHECK ("acquisition_cost" >= 0 AND "residual_value" >= 0 AND "residual_value" <= "acquisition_cost"),
        CONSTRAINT "chk_medical_equipment_warranty" CHECK ("warranty_until" IS NULL OR "warranty_until" >= "acquisition_date"),
        CONSTRAINT "chk_medical_equipment_reason" CHECK ("status" NOT IN ('out_of_service','decommissioned') OR length(btrim(coalesce("status_reason", ''))) > 0)
      )
    `)
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_medical_equipment_serial" ON "medical_equipment" ("tenant_id", lower(btrim("brand")), lower(btrim("model")), lower(btrim("serial_number")))'
    )
    await queryRunner.query('CREATE INDEX "idx_medical_equipment_facility_status" ON "medical_equipment" ("tenant_id", "facility_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_medical_equipment_room" ON "medical_equipment" ("room_id") WHERE "room_id" IS NOT NULL')

    await queryRunner.query(`
      CREATE TABLE "equipment_counters" (
        "tenant_id" uuid PRIMARY KEY,
        "last_value" integer NOT NULL DEFAULT 0,
        CONSTRAINT "fk_equipment_counters_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT
      )
    `)

    await queryRunner.query(`
      CREATE TABLE "equipment_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "equipment_id" uuid NOT NULL,
        "event_type" varchar(20) NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20),
        "from_facility_id" uuid,
        "to_facility_id" uuid,
        "from_room_id" uuid,
        "to_room_id" uuid,
        "reason" varchar(300),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_equipment_history_equipment" FOREIGN KEY ("equipment_id", "tenant_id") REFERENCES "medical_equipment" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_equipment_history_changed_by" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_equipment_history_event" CHECK ("event_type" IN ('created','status','location','transfer')),
        CONSTRAINT "chk_equipment_history_transfer" CHECK ("event_type" <> 'transfer' OR ("from_facility_id" IS NOT NULL AND "to_facility_id" IS NOT NULL AND "from_facility_id" <> "to_facility_id" AND length(btrim(coalesce("reason", ''))) > 0))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_equipment_history_equipment" ON "equipment_history" ("equipment_id", "changed_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_equipment_history_immutable" BEFORE UPDATE OR DELETE ON "equipment_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    await queryRunner.query(`
      CREATE TABLE "equipment_certifications" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "equipment_id" uuid NOT NULL,
        "kind" varchar(30) NOT NULL,
        "certificate_number" varchar(100) NOT NULL,
        "issued_by" varchar(200) NOT NULL,
        "performed_at" date NOT NULL,
        "valid_until" date NOT NULL,
        "notes" varchar(500),
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_equipment_certifications_equipment" FOREIGN KEY ("equipment_id", "tenant_id") REFERENCES "medical_equipment" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_equipment_certifications_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "uq_equipment_certifications_number" UNIQUE ("tenant_id", "equipment_id", "kind", "certificate_number"),
        CONSTRAINT "chk_equipment_certifications_kind" CHECK ("kind" IN ('calibration','certification','safety_inspection','metrological_verification')),
        CONSTRAINT "chk_equipment_certifications_text" CHECK (length(btrim("certificate_number")) > 0 AND length(btrim("issued_by")) > 0),
        CONSTRAINT "chk_equipment_certifications_dates" CHECK ("valid_until" >= "performed_at")
      )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_equipment_certifications_equipment" ON "equipment_certifications" ("equipment_id", "kind", "valid_until")'
    )
    await queryRunner.query('CREATE INDEX "idx_equipment_certifications_valid" ON "equipment_certifications" ("tenant_id", "valid_until")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_equipment_certifications_immutable" BEFORE UPDATE OR DELETE ON "equipment_certifications" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    for (const table of ['medical_equipment', 'equipment_counters', 'equipment_history', 'equipment_certifications']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Guardián del equipo ────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION medical_equipment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        next_value integer;
        status_changed boolean;
        facility_changed boolean;
        room_changed boolean;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los equipos no se eliminan (se dan de baja)' USING ERRCODE = 'restrict_violation';
        END IF;

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'active' THEN
            RAISE EXCEPTION 'Un equipo nuevo debe iniciar en estado activo' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."acquisition_date" > current_date THEN
            RAISE EXCEPTION 'La fecha de adquisición no puede ser futura' USING ERRCODE = 'restrict_violation';
          END IF;
          INSERT INTO "equipment_counters" ("tenant_id", "last_value") VALUES (NEW."tenant_id", 1)
            ON CONFLICT ("tenant_id") DO UPDATE SET "last_value" = "equipment_counters"."last_value" + 1
            RETURNING "last_value" INTO next_value;
          NEW."code" := 'EQ-' || lpad(next_value::text, 6, '0');
          NEW."status_changed_at" := clock_timestamp();
          NEW."change_reason" := NULL;
          RETURN NEW;
        END IF;

        IF OLD."status" = 'decommissioned' THEN
          RAISE EXCEPTION 'El equipo % está dado de baja y ya no puede cambiar', OLD."code" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code" THEN
          RAISE EXCEPTION 'La identidad del equipo (hospital, código) no puede cambiar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."acquisition_date" IS DISTINCT FROM OLD."acquisition_date" AND NEW."acquisition_date" > current_date THEN
          RAISE EXCEPTION 'La fecha de adquisición no puede ser futura' USING ERRCODE = 'restrict_violation';
        END IF;

        status_changed := NEW."status" IS DISTINCT FROM OLD."status";
        facility_changed := NEW."facility_id" IS DISTINCT FROM OLD."facility_id";
        room_changed := NEW."room_id" IS DISTINCT FROM OLD."room_id";

        IF status_changed THEN
          IF NOT (
               (OLD."status" = 'active'         AND NEW."status" IN ('in_maintenance', 'out_of_service', 'decommissioned'))
            OR (OLD."status" = 'in_maintenance' AND NEW."status" IN ('active', 'out_of_service', 'decommissioned'))
            OR (OLD."status" = 'out_of_service' AND NEW."status" IN ('active', 'in_maintenance', 'decommissioned'))
          ) THEN
            RAISE EXCEPTION 'Transición de estado inválida: de % a %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" IN ('out_of_service', 'decommissioned') THEN
            IF length(btrim(coalesce(NEW."change_reason", ''))) = 0 THEN
              RAISE EXCEPTION 'Poner un equipo fuera de servicio o darlo de baja exige un motivo' USING ERRCODE = 'restrict_violation';
            END IF;
            NEW."status_reason" := NEW."change_reason";
          ELSE
            NEW."status_reason" := NULL;
          END IF;
          NEW."status_changed_at" := clock_timestamp();
        END IF;

        IF facility_changed THEN
          IF status_changed THEN
            RAISE EXCEPTION 'El traslado entre sedes no puede combinarse con un cambio de estado' USING ERRCODE = 'restrict_violation';
          END IF;
          IF OLD."status" NOT IN ('active', 'out_of_service') THEN
            RAISE EXCEPTION 'Solo se puede trasladar un equipo activo o fuera de servicio (está %)', OLD."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF length(btrim(coalesce(NEW."change_reason", ''))) = 0 THEN
            RAISE EXCEPTION 'El traslado entre sedes exige un motivo' USING ERRCODE = 'restrict_violation';
          END IF;
          INSERT INTO "equipment_history" ("tenant_id", "equipment_id", "event_type", "from_facility_id", "to_facility_id", "from_room_id", "to_room_id", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", 'transfer', OLD."facility_id", NEW."facility_id", OLD."room_id", NEW."room_id", NEW."change_reason", NEW."changed_by");
        ELSIF room_changed THEN
          INSERT INTO "equipment_history" ("tenant_id", "equipment_id", "event_type", "from_facility_id", "to_facility_id", "from_room_id", "to_room_id", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", 'location', OLD."facility_id", NEW."facility_id", OLD."room_id", NEW."room_id", NEW."change_reason", NEW."changed_by");
        END IF;

        IF status_changed THEN
          INSERT INTO "equipment_history" ("tenant_id", "equipment_id", "event_type", "from_status", "to_status", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", 'status', OLD."status", NEW."status", NEW."change_reason", NEW."changed_by");
        END IF;

        -- El motivo y el autor valen solo para este cambio (un UPDATE posterior de otro módulo no los hereda).
        NEW."change_reason" := NULL;
        NEW."changed_by" := NULL;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_medical_equipment_guard" BEFORE INSERT OR UPDATE OR DELETE ON "medical_equipment" FOR EACH ROW EXECUTE FUNCTION medical_equipment_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION medical_equipment_created_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "equipment_history" ("tenant_id", "equipment_id", "event_type", "to_status", "to_facility_id", "to_room_id", "reason", "changed_by")
        VALUES (NEW."tenant_id", NEW."id", 'created', NEW."status", NEW."facility_id", NEW."room_id", 'Registro inicial', NEW."created_by");
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_medical_equipment_created_log" AFTER INSERT ON "medical_equipment" FOR EACH ROW EXECUTE FUNCTION medical_equipment_created_log()'
    )

    await queryRunner.query(`
      CREATE FUNCTION equipment_certification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE equipment_status text;
      BEGIN
        SELECT "status" INTO equipment_status FROM "medical_equipment" WHERE "id" = NEW."equipment_id" FOR SHARE;
        IF equipment_status = 'decommissioned' THEN
          RAISE EXCEPTION 'No se registran calibraciones sobre un equipo dado de baja' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."performed_at" > current_date THEN
          RAISE EXCEPTION 'La fecha de la calibración no puede ser futura' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_equipment_certification_guard" BEFORE INSERT ON "equipment_certifications" FOR EACH ROW EXECUTE FUNCTION equipment_certification_guard()'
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
          GRANT SELECT, INSERT, UPDATE ON "medical_equipment" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "equipment_counters" TO hospital_app;
          GRANT SELECT, INSERT ON "equipment_history" TO hospital_app;
          GRANT SELECT, INSERT ON "equipment_certifications" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "medical_equipment" FROM hospital_app;
          REVOKE DELETE, TRUNCATE ON "equipment_counters" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "equipment_history" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "equipment_certifications" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_equipment_certification_guard" ON "equipment_certifications"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_medical_equipment_created_log" ON "medical_equipment"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_medical_equipment_guard" ON "medical_equipment"')
    await queryRunner.query('DROP FUNCTION IF EXISTS equipment_certification_guard()')
    await queryRunner.query('DROP FUNCTION IF EXISTS medical_equipment_created_log()')
    await queryRunner.query('DROP FUNCTION IF EXISTS medical_equipment_guard()')
    await queryRunner.query('DROP TABLE IF EXISTS "equipment_certifications"')
    await queryRunner.query('DROP TABLE IF EXISTS "equipment_history"')
    await queryRunner.query('DROP TABLE IF EXISTS "equipment_counters"')
    await queryRunner.query('DROP TABLE IF EXISTS "medical_equipment"')
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
  }
}
