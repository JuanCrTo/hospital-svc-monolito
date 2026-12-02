import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['room:read', 'Consultar consultorios, su disponibilidad y ocupación'],
  ['room:write', 'Crear y modificar consultorios'],
  ['room:manage_status', 'Poner consultorios en mantenimiento, inactivarlos o reactivarlos']
]

/** Roles (por código) a los que se concede cada permiso al migrar; las plantillas de rol llevan lo mismo. */
const GRANTS: Record<string, string[]> = {
  tenant_admin: ['room:read', 'room:write', 'room:manage_status'],
  it_security_admin: ['room:read', 'room:write'],
  medical_director: ['room:read', 'room:write', 'room:manage_status'],
  head_nurse: ['room:read', 'room:manage_status'],
  physician: ['room:read'],
  admissions: ['room:read'],
  patient_services: ['room:read']
}

/**
 * Consultorios (gestión de salas de atención ambulatoria), con las reglas críticas en la BD:
 * - Catálogo por sede (código único por sede, departamento de la MISMA sede) y estado active ↔ maintenance ↔ inactive
 *   con motivo obligatorio, vigencia opcional e historial inmutable (patrón de camas).
 * - Un consultorio NO pasa a mantenimiento/inactivo teniendo agendas activas o citas futuras asignadas: se rechaza
 *   (409) indicando cuántas y cuáles; hay que reasignarlas o cancelarlas antes.
 * - `provider_schedules.room_id` y `appointments.room_id` (nullable, FK compuesta al mismo hospital y sede): un
 *   consultorio no recibe asignaciones nuevas si no está activo (bloqueo FOR SHARE: carrera contra el cambio de estado
 *   resuelta por la BD), dos agendas activas no usan el mismo consultorio a la misma hora, y dos citas activas no se cruzan.
 */
export class Rooms20261117300000 implements MigrationInterface {
  name = 'Rooms20261117300000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist')
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'timerange') THEN
          CREATE TYPE timerange AS RANGE (subtype = time);
        END IF;
      END $$
    `)

    await queryRunner.query(`
      CREATE TABLE "rooms" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "department_id" uuid,
        "code" varchar(30) NOT NULL,
        "name" varchar(200) NOT NULL,
        "room_type" varchar(30) NOT NULL,
        "floor" varchar(20),
        "location" varchar(200),
        "capacity" smallint NOT NULL DEFAULT 1,
        "equipment" text[] NOT NULL DEFAULT '{}',
        "is_accessible" boolean NOT NULL DEFAULT false,
        "accessibility_notes" varchar(300),
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "status_reason" varchar(300),
        "status_until" timestamptz,
        "status_changed_at" timestamptz NOT NULL DEFAULT now(),
        "status_changed_by" uuid,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_rooms_tenant_facility_code" UNIQUE ("tenant_id", "facility_id", "code"),
        CONSTRAINT "uq_rooms_identity" UNIQUE ("id", "tenant_id", "facility_id"),
        CONSTRAINT "fk_rooms_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rooms_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rooms_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rooms_status_changed_by" FOREIGN KEY ("status_changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_rooms_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_rooms_code" CHECK ("code" = upper(btrim("code")) AND length("code") > 0),
        CONSTRAINT "chk_rooms_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_rooms_type" CHECK ("room_type" IN ('general_consultation','specialty','procedures','sample_collection','dressings','dental','vaccination','triage','therapy','imaging','other')),
        CONSTRAINT "chk_rooms_status" CHECK ("status" IN ('active','maintenance','inactive')),
        CONSTRAINT "chk_rooms_capacity" CHECK ("capacity" BETWEEN 1 AND 50),
        CONSTRAINT "chk_rooms_equipment" CHECK (cardinality("equipment") <= 100),
        CONSTRAINT "chk_rooms_status_until" CHECK ("status_until" IS NULL OR "status" = 'maintenance')
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_rooms_tenant_facility_status" ON "rooms" ("tenant_id", "facility_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_rooms_department" ON "rooms" ("department_id") WHERE "department_id" IS NOT NULL')

    await queryRunner.query(`
      CREATE TABLE "room_status_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "room_id" uuid NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20) NOT NULL,
        "reason" varchar(300),
        "valid_until" timestamptz,
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_room_status_history_room" FOREIGN KEY ("room_id") REFERENCES "rooms" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_room_status_history_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_room_status_history_room" ON "room_status_history" ("room_id", "changed_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_room_status_history_immutable" BEFORE UPDATE OR DELETE ON "room_status_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    for (const table of ['rooms', 'room_status_history']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Guardián del consultorio: identidad, departamento de la sede, transiciones y vaciado previo ──
    await queryRunner.query(`
      CREATE FUNCTION room_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        schedule_count integer;
        appointment_count integer;
        schedule_ids text;
        appointment_ids text;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Rooms cannot be deleted (set them to inactive)' USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."department_id" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."department_id" IS DISTINCT FROM OLD."department_id") THEN
          IF NOT EXISTS (
            SELECT 1 FROM "departments" d
            WHERE d."id" = NEW."department_id" AND d."tenant_id" = NEW."tenant_id" AND d."facility_id" = NEW."facility_id"
          ) THEN
            RAISE EXCEPTION 'The department must belong to the same facility as the room' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'active' THEN
            RAISE EXCEPTION 'A new room must start as active' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."status_changed_at" := clock_timestamp();
          RETURN NEW;
        END IF;

        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."code" IS DISTINCT FROM OLD."code" THEN
          RAISE EXCEPTION 'Room identity (hospital, facility, code) cannot change' USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF NOT (
               (OLD."status" = 'active'      AND NEW."status" IN ('maintenance', 'inactive'))
            OR (OLD."status" = 'maintenance' AND NEW."status" IN ('active', 'inactive'))
            OR (OLD."status" = 'inactive'    AND NEW."status" IN ('active'))
          ) THEN
            RAISE EXCEPTION 'Invalid room transition from % to %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF length(btrim(coalesce(NEW."status_reason", ''))) = 0 THEN
            RAISE EXCEPTION 'A room status change requires a reason' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" IN ('maintenance', 'inactive') THEN
            SELECT count(*), coalesce(array_to_string((array_agg(s."id"::text ORDER BY s."weekday", s."start_time"))[1:5], ', '), '')
              INTO schedule_count, schedule_ids
              FROM "provider_schedules" s WHERE s."room_id" = NEW."id" AND s."status" = 'active';
            SELECT count(*), coalesce(array_to_string((array_agg(a."id"::text ORDER BY a."starts_at"))[1:5], ', '), '')
              INTO appointment_count, appointment_ids
              FROM "appointments" a
              WHERE a."room_id" = NEW."id" AND a."status" IN ('scheduled', 'checked_in') AND a."ends_at" > now();
            IF schedule_count > 0 OR appointment_count > 0 THEN
              RAISE EXCEPTION 'The room still has % active schedule(s) [%] and % upcoming appointment(s) [%] assigned; reassign or cancel them first',
                schedule_count, schedule_ids, appointment_count, appointment_ids USING ERRCODE = 'restrict_violation';
            END IF;
          END IF;
          NEW."status_changed_at" := clock_timestamp();
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query('CREATE TRIGGER "trg_rooms_guard" BEFORE INSERT OR UPDATE OR DELETE ON "rooms" FOR EACH ROW EXECUTE FUNCTION room_guard()')

    await queryRunner.query(`
      CREATE FUNCTION room_status_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status" THEN
          INSERT INTO "room_status_history" ("tenant_id", "room_id", "from_status", "to_status", "reason", "valid_until", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."status" END, NEW."status",
                  CASE WHEN TG_OP = 'INSERT' THEN 'Initial state' ELSE NEW."status_reason" END, NEW."status_until",
                  CASE WHEN TG_OP = 'INSERT' THEN NEW."created_by" ELSE NEW."status_changed_by" END);
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query('CREATE TRIGGER "trg_rooms_status_log" AFTER INSERT OR UPDATE ON "rooms" FOR EACH ROW EXECUTE FUNCTION room_status_log()')

    // ── Asignación a agendas y citas ───────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "provider_schedules"
        ADD COLUMN "room_id" uuid,
        ADD CONSTRAINT "fk_provider_schedules_room" FOREIGN KEY ("room_id", "tenant_id", "facility_id")
          REFERENCES "rooms" ("id", "tenant_id", "facility_id") ON DELETE RESTRICT
    `)
    await queryRunner.query(`
      ALTER TABLE "appointments"
        ADD COLUMN "room_id" uuid,
        ADD CONSTRAINT "fk_appointments_room" FOREIGN KEY ("room_id", "tenant_id", "facility_id")
          REFERENCES "rooms" ("id", "tenant_id", "facility_id") ON DELETE RESTRICT
    `)
    await queryRunner.query('CREATE INDEX "idx_provider_schedules_room" ON "provider_schedules" ("room_id") WHERE "room_id" IS NOT NULL')
    await queryRunner.query('CREATE INDEX "idx_appointments_room" ON "appointments" ("room_id", "starts_at") WHERE "room_id" IS NOT NULL')
    await queryRunner.query(`
      ALTER TABLE "provider_schedules"
        ADD CONSTRAINT "ex_provider_schedules_room_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "room_id" WITH =, "weekday" WITH =, timerange("start_time", "end_time") WITH &&
        ) WHERE ("status" = 'active' AND "room_id" IS NOT NULL)
    `)
    await queryRunner.query(`
      ALTER TABLE "appointments"
        ADD CONSTRAINT "ex_appointments_room_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "room_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&
        ) WHERE ("status" IN ('scheduled', 'checked_in') AND "room_id" IS NOT NULL)
    `)

    await queryRunner.query(`
      CREATE FUNCTION assert_room_assignable(p_room_id uuid) RETURNS void LANGUAGE plpgsql AS $$
      DECLARE room_status text;
      BEGIN
        SELECT "status" INTO room_status FROM "rooms" WHERE "id" = p_room_id FOR SHARE;
        IF room_status IS NULL THEN
          RAISE EXCEPTION 'Room not found' USING ERRCODE = 'restrict_violation';
        END IF;
        IF room_status <> 'active' THEN
          RAISE EXCEPTION 'The room is % and cannot receive new assignments', room_status USING ERRCODE = 'restrict_violation';
        END IF;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE FUNCTION provider_schedule_room_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE upcoming integer;
      BEGIN
        IF NEW."room_id" IS NOT NULL AND NEW."status" = 'active'
           AND (TG_OP = 'INSERT' OR NEW."room_id" IS DISTINCT FROM OLD."room_id" OR OLD."status" <> 'active') THEN
          PERFORM assert_room_assignable(NEW."room_id");
        END IF;
        IF TG_OP = 'UPDATE' AND OLD."room_id" IS NOT NULL AND NEW."room_id" IS DISTINCT FROM OLD."room_id" THEN
          SELECT count(*) INTO upcoming FROM "appointments" a
            WHERE a."schedule_id" = NEW."id" AND a."room_id" = OLD."room_id" AND a."status" IN ('scheduled', 'checked_in') AND a."ends_at" > now();
          IF upcoming > 0 THEN
            RAISE EXCEPTION 'The schedule has % upcoming appointment(s) in its current room; reschedule or cancel them first', upcoming
              USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_provider_schedule_room_guard" BEFORE INSERT OR UPDATE ON "provider_schedules" FOR EACH ROW EXECUTE FUNCTION provider_schedule_room_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION appointment_room_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          IF OLD."room_id" IS NOT NULL AND NEW."room_id" IS NULL THEN
            RAISE EXCEPTION 'The room of an appointment cannot be removed' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."room_id" IS DISTINCT FROM OLD."room_id" AND NOT (OLD."status" = 'scheduled' AND NEW."status" = 'scheduled') THEN
            RAISE EXCEPTION 'Only a scheduled appointment can change room' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NEW."room_id" IS NOT NULL AND NEW."status" = 'scheduled'
           AND (TG_OP = 'INSERT' OR NEW."room_id" IS DISTINCT FROM OLD."room_id"
                OR NEW."starts_at" IS DISTINCT FROM OLD."starts_at" OR NEW."ends_at" IS DISTINCT FROM OLD."ends_at") THEN
          PERFORM assert_room_assignable(NEW."room_id");
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_appointment_room_guard" BEFORE INSERT OR UPDATE ON "appointments" FOR EACH ROW EXECUTE FUNCTION appointment_room_guard()'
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
          GRANT SELECT, INSERT, UPDATE ON "rooms" TO hospital_app;
          GRANT SELECT, INSERT ON "room_status_history" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "rooms" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "room_status_history" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_appointment_room_guard" ON "appointments"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_provider_schedule_room_guard" ON "provider_schedules"')
    await queryRunner.query('DROP FUNCTION IF EXISTS appointment_room_guard()')
    await queryRunner.query('DROP FUNCTION IF EXISTS provider_schedule_room_guard()')
    await queryRunner.query('DROP FUNCTION IF EXISTS assert_room_assignable(uuid)')
    await queryRunner.query('ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "ex_appointments_room_overlap"')
    await queryRunner.query('ALTER TABLE "provider_schedules" DROP CONSTRAINT IF EXISTS "ex_provider_schedules_room_overlap"')
    await queryRunner.query('ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "fk_appointments_room", DROP COLUMN IF EXISTS "room_id"')
    await queryRunner.query('ALTER TABLE "provider_schedules" DROP CONSTRAINT IF EXISTS "fk_provider_schedules_room", DROP COLUMN IF EXISTS "room_id"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_rooms_status_log" ON "rooms"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_rooms_guard" ON "rooms"')
    await queryRunner.query('DROP FUNCTION IF EXISTS room_status_log()')
    await queryRunner.query('DROP FUNCTION IF EXISTS room_guard()')
    await queryRunner.query('DROP TABLE IF EXISTS "room_status_history"')
    await queryRunner.query('DROP TABLE IF EXISTS "rooms"')
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [codes])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
  }
}
