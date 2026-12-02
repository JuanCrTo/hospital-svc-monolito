import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['shift_settings', 'shift_holidays', 'shift_templates', 'shift_periods', 'shift_assignments', 'shift_swaps']

const PERMISSIONS: Array<[string, string]> = [
  ['shift:read', 'Consultar turnos, cobertura y horas programadas'],
  ['shift:write', 'Crear plantillas de turno y programar, confirmar o cancelar turnos'],
  ['shift:approve', 'Publicar la programación, aprobar intercambios de turnos y configurar reglas de turnos']
]

/**
 * Programación de turnos del personal (plantillas, asignaciones, periodos publicados e intercambios).
 * Las reglas críticas las hace cumplir la BD, independiente del servicio:
 * - un empleado no tiene dos turnos activos que se crucen en NINGUNA sede (EXCLUDE por hospital + empleado + tstzrange);
 * - descanso mínimo entre turnos y tope semanal de minutos (parámetros por hospital en `shift_settings`, con valores por defecto);
 * - no se programa a un empleado retirado/suspendido, ni fuera de su vinculación, ni durante licencia/vacaciones/suspensión;
 * - máquina de estados de la asignación (planned → confirmed → completed | absent; cancelación con motivo; finales inmutables);
 * - el empleado de un turno solo cambia mediante un intercambio aprobado, y el intercambio es atómico (trigger);
 * - quien aprueba un intercambio es una tercera persona (distinta de ambos empleados y de quien lo propuso/aceptó);
 * - un periodo publicado no admite nuevas asignaciones.
 * Errores de integridad: 23P01 (cruce) y 23001 (reglas) → HTTP 409.
 */
export class Shifts20261117100000 implements MigrationInterface {
  name = 'Shifts20261117100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist')

    // ── Parámetros por hospital (valores por defecto aplican si no hay fila) ─────────────
    await queryRunner.query(`
      CREATE TABLE "shift_settings" (
        "tenant_id" uuid PRIMARY KEY,
        "min_rest_minutes" integer NOT NULL DEFAULT 660,
        "max_weekly_minutes" integer NOT NULL DEFAULT 2880,
        "night_start" time NOT NULL DEFAULT '19:00',
        "night_end" time NOT NULL DEFAULT '06:00',
        "updated_by" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_shift_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_settings_user" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_shift_settings_rest" CHECK ("min_rest_minutes" BETWEEN 0 AND 1440),
        CONSTRAINT "chk_shift_settings_weekly" CHECK ("max_weekly_minutes" BETWEEN 60 AND 10080),
        CONSTRAINT "chk_shift_settings_night" CHECK ("night_start" <> "night_end")
      )
    `)

    await queryRunner.query(`
      CREATE TABLE "shift_holidays" (
        "tenant_id" uuid NOT NULL,
        "holiday_date" date NOT NULL,
        "name" varchar(120) NOT NULL,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("tenant_id", "holiday_date"),
        CONSTRAINT "fk_shift_holidays_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_holidays_user" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL
      )
    `)

    // ── Plantillas de turno ────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "shift_templates" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid,
        "department_id" uuid,
        "code" varchar(30) NOT NULL,
        "name" varchar(120) NOT NULL,
        "shift_type" varchar(20) NOT NULL,
        "start_time" time NOT NULL,
        "end_time" time NOT NULL,
        "crosses_midnight" boolean NOT NULL,
        "min_staff" integer NOT NULL DEFAULT 1,
        "color" varchar(7),
        "status" varchar(10) NOT NULL DEFAULT 'active',
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_shift_templates_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_shift_templates_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_templates_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_templates_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_templates_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_shift_templates_type" CHECK ("shift_type" IN ('diurno','nocturno','mixto','guardia','otro')),
        CONSTRAINT "chk_shift_templates_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_shift_templates_times" CHECK ("start_time" <> "end_time"),
        CONSTRAINT "chk_shift_templates_midnight" CHECK ("crosses_midnight" = ("end_time" < "start_time")),
        CONSTRAINT "chk_shift_templates_min_staff" CHECK ("min_staff" BETWEEN 0 AND 500),
        CONSTRAINT "chk_shift_templates_color" CHECK ("color" IS NULL OR "color" ~ '^#[0-9A-Fa-f]{6}$')
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_shift_templates_tenant_facility" ON "shift_templates" ("tenant_id", "facility_id", "status")')

    // ── Periodos de programación (borrador → publicado) ────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "shift_periods" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "department_id" uuid,
        "period_start" date NOT NULL,
        "period_end" date NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'draft',
        "published_by" uuid,
        "published_at" timestamptz,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_shift_periods_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_periods_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_periods_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_periods_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_periods_published_by" FOREIGN KEY ("published_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_shift_periods_status" CHECK ("status" IN ('draft','published')),
        CONSTRAINT "chk_shift_periods_range" CHECK ("period_end" >= "period_start" AND "period_end" - "period_start" <= 61),
        CONSTRAINT "chk_shift_periods_published" CHECK (("status" = 'published') = ("published_by" IS NOT NULL AND "published_at" IS NOT NULL)),
        CONSTRAINT "ex_shift_periods_scope" EXCLUDE USING gist (
          "tenant_id" WITH =, "facility_id" WITH =,
          (COALESCE("department_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
          daterange("period_start", "period_end", '[]') WITH &&
        )
      )
    `)

    // ── Asignaciones de turno ──────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "shift_assignments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "department_id" uuid,
        "employee_id" uuid NOT NULL,
        "template_id" uuid NOT NULL,
        "shift_date" date NOT NULL,
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "status" varchar(12) NOT NULL DEFAULT 'planned',
        "notes" varchar(500),
        "confirmed_at" timestamptz,
        "cancellation_reason" varchar(500),
        "canceled_at" timestamptz,
        "canceled_by" uuid,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_shift_assignments_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_template" FOREIGN KEY ("template_id") REFERENCES "shift_templates" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_assignments_canceled_by" FOREIGN KEY ("canceled_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_shift_assignments_status" CHECK ("status" IN ('planned','confirmed','completed','absent','cancelled')),
        CONSTRAINT "chk_shift_assignments_range" CHECK ("ends_at" > "starts_at" AND "ends_at" - "starts_at" <= interval '24 hours'),
        CONSTRAINT "chk_shift_assignments_cancellation" CHECK (
          "status" <> 'cancelled' OR ("canceled_at" IS NOT NULL AND length(btrim(coalesce("cancellation_reason", ''))) > 0)
        ),
        CONSTRAINT "ex_shift_assignments_employee_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "employee_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&
        ) WHERE ("status" IN ('planned','confirmed','completed')) DEFERRABLE INITIALLY IMMEDIATE
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_shift_assignments_facility_date" ON "shift_assignments" ("tenant_id", "facility_id", "shift_date")')
    await queryRunner.query('CREATE INDEX "idx_shift_assignments_employee" ON "shift_assignments" ("tenant_id", "employee_id", "starts_at")')

    // ── Intercambios de turnos ─────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "shift_swaps" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "shift_a_id" uuid NOT NULL,
        "shift_b_id" uuid NOT NULL,
        "employee_a_id" uuid NOT NULL,
        "employee_b_id" uuid NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'proposed',
        "reason" varchar(500),
        "requested_by" uuid NOT NULL,
        "accepted_by" uuid,
        "accepted_at" timestamptz,
        "decided_by" uuid,
        "decided_at" timestamptz,
        "decision_note" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_shift_swaps_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_shift_a" FOREIGN KEY ("shift_a_id") REFERENCES "shift_assignments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_shift_b" FOREIGN KEY ("shift_b_id") REFERENCES "shift_assignments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_employee_a" FOREIGN KEY ("employee_a_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_employee_b" FOREIGN KEY ("employee_b_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_accepted_by" FOREIGN KEY ("accepted_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_shift_swaps_decided_by" FOREIGN KEY ("decided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_shift_swaps_status" CHECK ("status" IN ('proposed','accepted','approved','rejected','declined','cancelled')),
        CONSTRAINT "chk_shift_swaps_distinct" CHECK ("shift_a_id" <> "shift_b_id" AND "employee_a_id" <> "employee_b_id"),
        CONSTRAINT "chk_shift_swaps_approver" CHECK (
          "decided_by" IS NULL OR ("decided_by" <> "requested_by" AND "decided_by" IS DISTINCT FROM "accepted_by")
        ),
        CONSTRAINT "chk_shift_swaps_state_data" CHECK (
          ("status" NOT IN ('accepted','approved') OR ("accepted_by" IS NOT NULL AND "accepted_at" IS NOT NULL))
          AND ("status" NOT IN ('approved','rejected') OR ("decided_by" IS NOT NULL AND "decided_at" IS NOT NULL))
        )
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_shift_swaps_open_a" ON "shift_swaps" ("shift_a_id") WHERE "status" IN ('proposed','accepted')`
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_shift_swaps_open_b" ON "shift_swaps" ("shift_b_id") WHERE "status" IN ('proposed','accepted')`
    )
    await queryRunner.query('CREATE INDEX "idx_shift_swaps_tenant_status" ON "shift_swaps" ("tenant_id", "facility_id", "status")')

    // ── Funciones auxiliares ───────────────────────────────────────────────────────────
    // Bloqueo por empleado (mismo orden de adquisición siempre): serializa las escrituras de un mismo empleado.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_lock_employee(p_employee uuid) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtextextended('shift:employee:' || p_employee::text, 0));
      END
      $$
    `)
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_assert_employee(p_tenant uuid, p_employee uuid, p_tz text, p_start timestamptz, p_end timestamptz)
      RETURNS void LANGUAGE plpgsql AS $$
      DECLARE
        e employees%ROWTYPE;
        d1 date := (p_start AT TIME ZONE p_tz)::date;
        d2 date := ((p_end - interval '1 second') AT TIME ZONE p_tz)::date;
      BEGIN
        SELECT * INTO e FROM employees WHERE "id" = p_employee AND "tenant_id" = p_tenant;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Employee not found in this hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF e."status" IN ('retirado', 'suspendido') THEN
          RAISE EXCEPTION 'Employee is not active (%); cannot be scheduled', e."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF d1 < e."hire_date" THEN
          RAISE EXCEPTION 'Employee cannot be scheduled before the hire date' USING ERRCODE = 'restrict_violation';
        END IF;
        IF e."termination_date" IS NOT NULL AND d1 > e."termination_date" THEN
          RAISE EXCEPTION 'Employee cannot be scheduled after the termination date' USING ERRCODE = 'restrict_violation';
        END IF;
        IF EXISTS (
          SELECT 1 FROM employee_novelties n
          WHERE n."tenant_id" = p_tenant AND n."employee_id" = p_employee
            AND n."type" IN ('licencia', 'vacaciones', 'suspension') AND n."start_date" IS NOT NULL
            AND n."start_date" <= d2
            AND (n."end_date" >= d1
                 OR (n."end_date" IS NULL AND NOT EXISTS (
                      SELECT 1 FROM employee_novelties r
                      WHERE r."employee_id" = n."employee_id" AND r."type" = 'reintegro' AND r."created_at" > n."created_at"
                        AND COALESCE(r."start_date", (r."created_at" AT TIME ZONE p_tz)::date) <= d1)))
        ) THEN
          RAISE EXCEPTION 'Employee has an approved leave, vacation or suspension during that shift' USING ERRCODE = 'restrict_violation';
        END IF;
      END
      $$
    `)

    // ── Guard de asignaciones (identidad, estados, derivación de instantes, elegibilidad) ──
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        t shift_templates%ROWTYPE;
        v_tz text;
        v_swap uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Shift assignments cannot be deleted; cancel them instead' USING ERRCODE = 'restrict_violation';
        END IF;

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'planned' THEN
            RAISE EXCEPTION 'A new shift must start as planned' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT * INTO t FROM shift_templates WHERE "id" = NEW."template_id" AND "tenant_id" = NEW."tenant_id";
          IF NOT FOUND OR t."status" <> 'active' OR (t."facility_id" IS NOT NULL AND t."facility_id" <> NEW."facility_id") THEN
            RAISE EXCEPTION 'Shift template is not available for this facility' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT "timezone" INTO v_tz FROM facilities WHERE "id" = NEW."facility_id" AND "tenant_id" = NEW."tenant_id";
          IF v_tz IS NULL THEN
            RAISE EXCEPTION 'Facility not found in this hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."department_id" IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM departments d WHERE d."id" = NEW."department_id" AND d."tenant_id" = NEW."tenant_id" AND d."facility_id" = NEW."facility_id"
          ) THEN
            RAISE EXCEPTION 'Department does not belong to the facility' USING ERRCODE = 'restrict_violation';
          END IF;
          -- Los instantes se derivan SIEMPRE aquí, en la zona horaria de la sede.
          NEW."starts_at" := (NEW."shift_date" + t."start_time") AT TIME ZONE v_tz;
          NEW."ends_at" := (NEW."shift_date" + t."end_time" + CASE WHEN t."crosses_midnight" THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE v_tz;
          PERFORM shift_lock_employee(NEW."employee_id");
          IF EXISTS (
            SELECT 1 FROM shift_periods p
            WHERE p."tenant_id" = NEW."tenant_id" AND p."facility_id" = NEW."facility_id" AND p."status" = 'published'
              AND NEW."shift_date" BETWEEN p."period_start" AND p."period_end"
              AND (p."department_id" IS NULL OR p."department_id" IS NOT DISTINCT FROM NEW."department_id")
          ) THEN
            RAISE EXCEPTION 'The schedule for that period is published; it can only change through swaps or cancellations' USING ERRCODE = 'restrict_violation';
          END IF;
          PERFORM shift_assert_employee(NEW."tenant_id", NEW."employee_id", v_tz, NEW."starts_at", NEW."ends_at");
          RETURN NEW;
        END IF;

        -- UPDATE
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."department_id" IS DISTINCT FROM OLD."department_id" OR NEW."template_id" IS DISTINCT FROM OLD."template_id"
           OR NEW."shift_date" IS DISTINCT FROM OLD."shift_date" OR NEW."starts_at" IS DISTINCT FROM OLD."starts_at"
           OR NEW."ends_at" IS DISTINCT FROM OLD."ends_at" OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Shift identity (hospital, facility, department, template, date, times, author) cannot change' USING ERRCODE = 'restrict_violation';
        END IF;

        IF OLD."status" IN ('completed', 'absent', 'cancelled') THEN
          RAISE EXCEPTION 'Shift is % and can no longer change', OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'planned' AND NEW."status" IN ('confirmed', 'cancelled'))
          OR (OLD."status" = 'confirmed' AND NEW."status" IN ('completed', 'absent', 'cancelled'))
        ) THEN
          RAISE EXCEPTION 'Invalid shift transition % -> %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IN ('completed', 'absent') AND NEW."starts_at" > now() THEN
          RAISE EXCEPTION 'A shift cannot be marked % before it starts', NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'cancelled' AND (NEW."canceled_at" IS NULL OR length(btrim(coalesce(NEW."cancellation_reason", ''))) = 0) THEN
          RAISE EXCEPTION 'A cancellation requires a reason' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" <> 'cancelled' AND (NEW."canceled_at" IS NOT NULL OR NEW."cancellation_reason" IS NOT NULL OR NEW."canceled_by" IS NOT NULL) THEN
          RAISE EXCEPTION 'Only a cancelled shift carries cancellation data' USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."employee_id" IS DISTINCT FROM OLD."employee_id" THEN
          v_swap := NULLIF(current_setting('app.shift_swap_id', true), '')::uuid;
          IF v_swap IS NULL OR NOT EXISTS (
            SELECT 1 FROM shift_swaps s
            WHERE s."id" = v_swap AND s."status" = 'approved' AND s."tenant_id" = OLD."tenant_id"
              AND ((s."shift_a_id" = OLD."id" AND s."employee_a_id" = OLD."employee_id" AND s."employee_b_id" = NEW."employee_id")
                OR (s."shift_b_id" = OLD."id" AND s."employee_b_id" = OLD."employee_id" AND s."employee_a_id" = NEW."employee_id"))
          ) THEN
            RAISE EXCEPTION 'The employee of a shift can only change through an approved swap' USING ERRCODE = 'restrict_violation';
          END IF;
          IF OLD."status" NOT IN ('planned', 'confirmed') OR NEW."status" <> OLD."status" THEN
            RAISE EXCEPTION 'Only a planned or confirmed shift can be swapped' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT "timezone" INTO v_tz FROM facilities WHERE "id" = NEW."facility_id";
          PERFORM shift_lock_employee(NEW."employee_id");
          PERFORM shift_assert_employee(NEW."tenant_id", NEW."employee_id", v_tz, NEW."starts_at", NEW."ends_at");
          NEW."status" := 'planned';
          NEW."confirmed_at" := NULL;
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_shift_assignment_guard"
      BEFORE INSERT OR UPDATE OR DELETE ON "shift_assignments"
      FOR EACH ROW EXECUTE FUNCTION shift_assignment_guard()
    `)

    // ── Descanso mínimo y tope semanal (se evalúan al final de la sentencia: ven el estado final de un intercambio) ──
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_assignment_limits() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        v_rest integer;
        v_weekly integer;
        v_tz text;
        v_week_start timestamptz;
        v_week_end timestamptz;
        v_minutes numeric;
      BEGIN
        IF NEW."status" NOT IN ('planned', 'confirmed', 'completed') THEN RETURN NULL; END IF;
        IF TG_OP = 'UPDATE' AND NEW."employee_id" = OLD."employee_id" THEN RETURN NULL; END IF;

        SELECT COALESCE((SELECT "min_rest_minutes" FROM shift_settings WHERE "tenant_id" = NEW."tenant_id"), 660),
               COALESCE((SELECT "max_weekly_minutes" FROM shift_settings WHERE "tenant_id" = NEW."tenant_id"), 2880)
          INTO v_rest, v_weekly;
        SELECT "timezone" INTO v_tz FROM facilities WHERE "id" = NEW."facility_id";

        IF v_rest > 0 AND EXISTS (
          SELECT 1 FROM shift_assignments o
          WHERE o."tenant_id" = NEW."tenant_id" AND o."employee_id" = NEW."employee_id" AND o."id" <> NEW."id"
            AND o."status" IN ('planned', 'confirmed', 'completed')
            AND NOT (tstzrange(o."starts_at", o."ends_at") && tstzrange(NEW."starts_at", NEW."ends_at"))
            AND tstzrange(o."starts_at", o."ends_at") && tstzrange(NEW."starts_at" - make_interval(mins => v_rest), NEW."ends_at" + make_interval(mins => v_rest))
        ) THEN
          RAISE EXCEPTION 'Minimum rest of % minutes between shifts is not met', v_rest USING ERRCODE = 'restrict_violation';
        END IF;

        v_week_start := date_trunc('week', NEW."starts_at" AT TIME ZONE v_tz) AT TIME ZONE v_tz;
        v_week_end := (date_trunc('week', NEW."starts_at" AT TIME ZONE v_tz) + interval '7 days') AT TIME ZONE v_tz;
        SELECT COALESCE(sum(extract(epoch FROM (o."ends_at" - o."starts_at")) / 60), 0) INTO v_minutes
          FROM shift_assignments o
          WHERE o."tenant_id" = NEW."tenant_id" AND o."employee_id" = NEW."employee_id"
            AND o."status" IN ('planned', 'confirmed', 'completed')
            AND o."starts_at" >= v_week_start AND o."starts_at" < v_week_end;
        IF v_minutes > v_weekly THEN
          RAISE EXCEPTION 'Weekly limit of % minutes would be exceeded', v_weekly USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER "trg_shift_assignment_limits"
      AFTER INSERT OR UPDATE ON "shift_assignments"
      DEFERRABLE INITIALLY IMMEDIATE
      FOR EACH ROW EXECUTE FUNCTION shift_assignment_limits()
    `)

    // ── Guard de intercambios + ejecución atómica ──────────────────────────────────────
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_swap_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        ua uuid; ub uuid; sa shift_assignments%ROWTYPE; sb shift_assignments%ROWTYPE;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Shift swaps cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT "user_id" INTO ua FROM employees WHERE "id" = NEW."employee_a_id" AND "tenant_id" = NEW."tenant_id";
        SELECT "user_id" INTO ub FROM employees WHERE "id" = NEW."employee_b_id" AND "tenant_id" = NEW."tenant_id";

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'proposed' THEN
            RAISE EXCEPTION 'A new swap must start as proposed' USING ERRCODE = 'restrict_violation';
          END IF;
          IF ua IS NULL OR NEW."requested_by" <> ua THEN
            RAISE EXCEPTION 'A swap can only be proposed by the employee who gives the shift' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT * INTO sa FROM shift_assignments WHERE "id" = NEW."shift_a_id" AND "tenant_id" = NEW."tenant_id";
          SELECT * INTO sb FROM shift_assignments WHERE "id" = NEW."shift_b_id" AND "tenant_id" = NEW."tenant_id";
          IF sa."id" IS NULL OR sb."id" IS NULL OR sa."employee_id" <> NEW."employee_a_id" OR sb."employee_id" <> NEW."employee_b_id"
             OR sa."status" NOT IN ('planned', 'confirmed') OR sb."status" NOT IN ('planned', 'confirmed')
             OR sa."starts_at" <= now() OR sb."starts_at" <= now() THEN
            RAISE EXCEPTION 'Both shifts must be upcoming, planned or confirmed and belong to the swap employees' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;

        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."shift_a_id" IS DISTINCT FROM OLD."shift_a_id" OR NEW."shift_b_id" IS DISTINCT FROM OLD."shift_b_id"
           OR NEW."employee_a_id" IS DISTINCT FROM OLD."employee_a_id" OR NEW."employee_b_id" IS DISTINCT FROM OLD."employee_b_id"
           OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by" OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Swap identity cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" IN ('approved', 'rejected', 'declined', 'cancelled') THEN
          RAISE EXCEPTION 'Swap is % and can no longer change', OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'proposed' AND NEW."status" IN ('accepted', 'declined', 'cancelled'))
          OR (OLD."status" = 'accepted' AND NEW."status" IN ('approved', 'rejected', 'cancelled'))
        ) THEN
          RAISE EXCEPTION 'Invalid swap transition % -> %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'accepted' AND (ub IS NULL OR NEW."accepted_by" IS DISTINCT FROM ub) THEN
          RAISE EXCEPTION 'A swap can only be accepted by the employee who receives the shift' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IN ('approved', 'rejected') THEN
          IF NEW."decided_by" IS NULL OR NEW."decided_by" IN (COALESCE(ua, NEW."requested_by"), COALESCE(ub, NEW."requested_by"), NEW."requested_by")
             OR NEW."decided_by" IS NOT DISTINCT FROM NEW."accepted_by" THEN
            RAISE EXCEPTION 'The approver must be a third person, different from both employees and from who proposed or accepted' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NEW."status" = 'approved' THEN
          SELECT * INTO sa FROM shift_assignments WHERE "id" = NEW."shift_a_id";
          SELECT * INTO sb FROM shift_assignments WHERE "id" = NEW."shift_b_id";
          IF sa."employee_id" <> NEW."employee_a_id" OR sb."employee_id" <> NEW."employee_b_id"
             OR sa."status" NOT IN ('planned', 'confirmed') OR sb."status" NOT IN ('planned', 'confirmed')
             OR sa."starts_at" <= now() OR sb."starts_at" <= now() THEN
            RAISE EXCEPTION 'The shifts changed since the swap was proposed; it can no longer be approved' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_shift_swap_guard"
      BEFORE INSERT OR UPDATE OR DELETE ON "shift_swaps"
      FOR EACH ROW EXECUTE FUNCTION shift_swap_guard()
    `)
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_swap_execute() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE v_count integer;
      BEGIN
        -- Orden fijo de bloqueo entre los dos empleados (evita interbloqueos entre intercambios simultáneos).
        PERFORM shift_lock_employee(LEAST(NEW."employee_a_id", NEW."employee_b_id"));
        PERFORM shift_lock_employee(GREATEST(NEW."employee_a_id", NEW."employee_b_id"));
        PERFORM set_config('app.shift_swap_id', NEW."id"::text, true);
        UPDATE shift_assignments
           SET "employee_id" = CASE WHEN "id" = NEW."shift_a_id" THEN NEW."employee_b_id" ELSE NEW."employee_a_id" END
         WHERE "id" IN (NEW."shift_a_id", NEW."shift_b_id");
        GET DIAGNOSTICS v_count = ROW_COUNT;
        PERFORM set_config('app.shift_swap_id', '', true);
        IF v_count <> 2 THEN
          RAISE EXCEPTION 'Swap could not move both shifts' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_shift_swap_execute"
      AFTER UPDATE OF "status" ON "shift_swaps"
      FOR EACH ROW WHEN (NEW."status" = 'approved' AND OLD."status" = 'accepted')
      EXECUTE FUNCTION shift_swap_execute()
    `)

    // ── Guard de periodos ──────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION shift_period_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF OLD."status" = 'published' THEN
            RAISE EXCEPTION 'A published period cannot be deleted' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN OLD;
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'draft' THEN
            RAISE EXCEPTION 'A new period must start as draft' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."department_id" IS DISTINCT FROM OLD."department_id" OR NEW."period_start" IS DISTINCT FROM OLD."period_start"
           OR NEW."period_end" IS DISTINCT FROM OLD."period_end" OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
          RAISE EXCEPTION 'Period scope and dates cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" = 'published' THEN
          RAISE EXCEPTION 'A published period can no longer change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'published' AND EXISTS (
          SELECT 1 FROM shift_periods p
          WHERE p."tenant_id" = NEW."tenant_id" AND p."facility_id" = NEW."facility_id" AND p."id" <> NEW."id" AND p."status" = 'published'
            AND daterange(p."period_start", p."period_end", '[]') && daterange(NEW."period_start", NEW."period_end", '[]')
            AND (p."department_id" IS NULL OR NEW."department_id" IS NULL OR p."department_id" = NEW."department_id")
        ) THEN
          RAISE EXCEPTION 'The period overlaps another published period of the facility' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_shift_period_guard"
      BEFORE INSERT OR UPDATE OR DELETE ON "shift_periods"
      FOR EACH ROW EXECUTE FUNCTION shift_period_guard()
    `)

    // ── RLS por hospital ───────────────────────────────────────────────────────────────
    for (const table of TENANT_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Permisos ───────────────────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Privilegios del rol de la aplicación (sin DELETE salvo periodos en borrador y festivos) ──
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "shift_settings", "shift_templates", "shift_assignments", "shift_swaps" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON "shift_periods" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "shift_holidays" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_shift_swap_execute" ON "shift_swaps"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_swaps"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_assignments"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_periods"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_templates"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_holidays"')
    await queryRunner.query('DROP TABLE IF EXISTS "shift_settings"')
    for (const fn of [
      'shift_period_guard()',
      'shift_swap_execute()',
      'shift_swap_guard()',
      'shift_assignment_limits()',
      'shift_assignment_guard()',
      'shift_assert_employee(uuid, uuid, text, timestamptz, timestamptz)',
      'shift_lock_employee(uuid)'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
  }
}
