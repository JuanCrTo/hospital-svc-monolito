import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['maintenance:read', 'Consultar planes, órdenes, historial, costos e indicadores de mantenimiento'],
  ['maintenance:write', 'Crear planes, programar, ejecutar y completar órdenes de mantenimiento'],
  ['maintenance:approve', 'Aprobar costos altos de mantenimiento y configurar el tope de aprobación'],
  ['maintenance:request', 'Solicitar mantenimiento correctivo de un equipo y ver las propias solicitudes']
]

const GRANTS: Record<string, string[]> = {
  tenant_admin: ['maintenance:read', 'maintenance:write', 'maintenance:approve', 'maintenance:request'],
  it_security_admin: ['maintenance:read', 'maintenance:request'],
  medical_director: ['maintenance:read', 'maintenance:request'],
  head_nurse: ['maintenance:read', 'maintenance:request']
}

/**
 * Mantenimiento de equipos médicos, con las reglas críticas en la BD:
 * - Planes preventivos por equipo (frecuencia en días o meses; la próxima fecha la calcula y la avanza la BD al completar).
 * - Órdenes preventivas/correctivas con máquina de estados por trigger (solicitada → programada → en curso → completada | cancelada),
 *   inmutables al cerrarse, una sola orden preventiva abierta por plan (la generación es idempotente) y una sola orden con
 *   inactividad en curso por equipo.
 * - El equipo pasa a in_maintenance al iniciar y vuelve a active al completar/cancelar con UPDATE condicional dentro de la
 *   misma transacción (solo esas transiciones); si el equipo no está activo, no se inicia.
 * - Costos numeric(14,2): repuestos (líneas), mano de obra y servicio externo; total, inactividad (minutos) calculados por la BD.
 *   Sobre el tope configurable por hospital se exige aprobación de una persona distinta de quien solicita y de quien completa.
 * - Checklist (obligatorios hechos antes de completar) e historial inmutable por equipo.
 */
export class Maintenance20261118200000 implements MigrationInterface {
  name = 'Maintenance20261118200000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "maintenance_settings" (
        "tenant_id" uuid PRIMARY KEY,
        "high_cost_threshold" numeric(14,2) NOT NULL,
        "preventive_grace_days" integer NOT NULL DEFAULT 0,
        "updated_by" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_maintenance_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_settings_user" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_maintenance_settings_threshold" CHECK ("high_cost_threshold" >= 0),
        CONSTRAINT "chk_maintenance_settings_grace" CHECK ("preventive_grace_days" BETWEEN 0 AND 90)
      )
    `)

    await queryRunner.query(`
      CREATE TABLE "maintenance_plans" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "equipment_id" uuid NOT NULL,
        "name" varchar(200) NOT NULL,
        "description" varchar(1000),
        "frequency_unit" varchar(10) NOT NULL,
        "frequency_value" integer NOT NULL,
        "requires_downtime" boolean NOT NULL DEFAULT false,
        "supplier_id" uuid,
        "checklist" jsonb NOT NULL DEFAULT '[]',
        "start_on" date NOT NULL,
        "last_done_on" date,
        "next_due_on" date NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'active',
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_maintenance_plans_name" UNIQUE ("tenant_id", "equipment_id", "name"),
        CONSTRAINT "fk_maintenance_plans_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_plans_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_plans_equipment" FOREIGN KEY ("equipment_id") REFERENCES "medical_equipment" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_plans_supplier" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_plans_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_maintenance_plans_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_maintenance_plans_unit" CHECK ("frequency_unit" IN ('days','months')),
        CONSTRAINT "chk_maintenance_plans_value" CHECK ("frequency_value" > 0 AND (("frequency_unit" = 'days' AND "frequency_value" <= 3650) OR ("frequency_unit" = 'months' AND "frequency_value" <= 120))),
        CONSTRAINT "chk_maintenance_plans_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_maintenance_plans_checklist" CHECK (jsonb_typeof("checklist") = 'array' AND jsonb_array_length("checklist") <= 100)
      )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_maintenance_plans_due" ON "maintenance_plans" ("tenant_id", "facility_id", "next_due_on") WHERE "status" = \'active\''
    )
    await queryRunner.query('CREATE INDEX "idx_maintenance_plans_equipment" ON "maintenance_plans" ("equipment_id")')

    await queryRunner.query(`
      CREATE TABLE "maintenance_orders" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "code" varchar(20) NOT NULL,
        "equipment_id" uuid NOT NULL,
        "plan_id" uuid,
        "order_type" varchar(12) NOT NULL,
        "priority" varchar(10) NOT NULL DEFAULT 'medium',
        "status" varchar(12) NOT NULL DEFAULT 'requested',
        "title" varchar(200) NOT NULL,
        "description" varchar(2000),
        "due_on" date,
        "requires_downtime" boolean NOT NULL DEFAULT true,
        "requested_by" uuid NOT NULL,
        "requested_at" timestamptz NOT NULL DEFAULT now(),
        "scheduled_for" timestamptz,
        "assigned_user_id" uuid,
        "supplier_id" uuid,
        "started_at" timestamptz,
        "started_by" uuid,
        "completed_at" timestamptz,
        "completed_by" uuid,
        "cancelled_at" timestamptz,
        "cancelled_by" uuid,
        "cancel_reason" varchar(500),
        "resolution" varchar(2000),
        "labor_cost" numeric(14,2) NOT NULL DEFAULT 0,
        "external_cost" numeric(14,2) NOT NULL DEFAULT 0,
        "parts_cost" numeric(14,2) NOT NULL DEFAULT 0,
        "total_cost" numeric(14,2) NOT NULL DEFAULT 0,
        "downtime_minutes" integer NOT NULL DEFAULT 0,
        "approved_by" uuid,
        "approved_at" timestamptz,
        "approved_total" numeric(14,2),
        "status_changed_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_maintenance_orders_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_maintenance_orders_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_equipment" FOREIGN KEY ("equipment_id") REFERENCES "medical_equipment" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_plan" FOREIGN KEY ("plan_id") REFERENCES "maintenance_plans" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_supplier" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_assigned" FOREIGN KEY ("assigned_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_approved_by" FOREIGN KEY ("approved_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_started_by" FOREIGN KEY ("started_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_completed_by" FOREIGN KEY ("completed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_orders_changed_by" FOREIGN KEY ("status_changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_maintenance_orders_title" CHECK (length(btrim("title")) > 0),
        CONSTRAINT "chk_maintenance_orders_type" CHECK ("order_type" IN ('preventive','corrective')),
        CONSTRAINT "chk_maintenance_orders_priority" CHECK ("priority" IN ('low','medium','high','urgent')),
        CONSTRAINT "chk_maintenance_orders_status" CHECK ("status" IN ('requested','scheduled','in_progress','completed','cancelled')),
        CONSTRAINT "chk_maintenance_orders_plan" CHECK (("order_type" = 'preventive' AND "plan_id" IS NOT NULL AND "due_on" IS NOT NULL) OR ("order_type" = 'corrective' AND "plan_id" IS NULL)),
        CONSTRAINT "chk_maintenance_orders_executor" CHECK ("assigned_user_id" IS NULL OR "supplier_id" IS NULL),
        CONSTRAINT "chk_maintenance_orders_costs" CHECK ("labor_cost" >= 0 AND "external_cost" >= 0 AND "parts_cost" >= 0 AND "total_cost" >= 0),
        CONSTRAINT "chk_maintenance_orders_external" CHECK ("external_cost" = 0 OR "supplier_id" IS NOT NULL),
        CONSTRAINT "chk_maintenance_orders_downtime" CHECK ("downtime_minutes" >= 0),
        CONSTRAINT "chk_maintenance_orders_approval" CHECK (
          ("approved_by" IS NULL AND "approved_at" IS NULL AND "approved_total" IS NULL)
          OR ("approved_by" IS NOT NULL AND "approved_at" IS NOT NULL AND "approved_total" IS NOT NULL AND "approved_total" >= 0)
        ),
        CONSTRAINT "chk_maintenance_orders_sod" CHECK ("approved_by" IS NULL OR "approved_by" <> "requested_by"),
        CONSTRAINT "chk_maintenance_orders_completed" CHECK ("status" <> 'completed' OR ("completed_at" IS NOT NULL AND "started_at" IS NOT NULL AND "completed_by" IS NOT NULL AND length(btrim(coalesce("resolution", ''))) > 0)),
        CONSTRAINT "chk_maintenance_orders_cancelled" CHECK ("status" <> 'cancelled' OR ("cancelled_at" IS NOT NULL AND length(btrim(coalesce("cancel_reason", ''))) > 0))
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_maintenance_orders_plan_open" ON "maintenance_orders" ("plan_id") WHERE "plan_id" IS NOT NULL AND "status" IN ('requested','scheduled','in_progress')`
    )
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_maintenance_orders_plan_due" ON "maintenance_orders" ("plan_id", "due_on") WHERE "plan_id" IS NOT NULL'
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_maintenance_orders_downtime" ON "maintenance_orders" ("equipment_id") WHERE "status" = 'in_progress' AND "requires_downtime"`
    )
    await queryRunner.query(
      'CREATE INDEX "idx_maintenance_orders_list" ON "maintenance_orders" ("tenant_id", "facility_id", "status", "requested_at" DESC)'
    )
    await queryRunner.query('CREATE INDEX "idx_maintenance_orders_equipment" ON "maintenance_orders" ("equipment_id", "requested_at")')
    await queryRunner.query('CREATE INDEX "idx_maintenance_orders_requester" ON "maintenance_orders" ("requested_by")')

    await queryRunner.query(`
      CREATE TABLE "maintenance_order_parts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "part_code" varchar(50),
        "description" varchar(200) NOT NULL,
        "quantity" numeric(14,4) NOT NULL,
        "unit_cost" numeric(14,4) NOT NULL,
        "line_cost" numeric(14,2) GENERATED ALWAYS AS (round("quantity" * "unit_cost", 2)) STORED,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_maintenance_parts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_parts_order" FOREIGN KEY ("order_id") REFERENCES "maintenance_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_parts_user" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_maintenance_parts_description" CHECK (length(btrim("description")) > 0),
        CONSTRAINT "chk_maintenance_parts_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "chk_maintenance_parts_cost" CHECK ("unit_cost" >= 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_maintenance_parts_order" ON "maintenance_order_parts" ("order_id")')

    await queryRunner.query(`
      CREATE TABLE "maintenance_order_checklist" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "description" varchar(300) NOT NULL,
        "is_required" boolean NOT NULL DEFAULT true,
        "is_done" boolean NOT NULL DEFAULT false,
        "done_by" uuid,
        "done_at" timestamptz,
        "notes" varchar(300),
        CONSTRAINT "uq_maintenance_checklist_position" UNIQUE ("order_id", "position"),
        CONSTRAINT "fk_maintenance_checklist_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_checklist_order" FOREIGN KEY ("order_id") REFERENCES "maintenance_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_checklist_user" FOREIGN KEY ("done_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_maintenance_checklist_description" CHECK (length(btrim("description")) > 0),
        CONSTRAINT "chk_maintenance_checklist_done" CHECK (("is_done" AND "done_at" IS NOT NULL AND "done_by" IS NOT NULL) OR (NOT "is_done" AND "done_at" IS NULL AND "done_by" IS NULL))
      )
    `)

    await queryRunner.query(`
      CREATE TABLE "maintenance_order_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "from_status" varchar(12),
        "to_status" varchar(12) NOT NULL,
        "reason" varchar(500),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_maintenance_events_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_events_order" FOREIGN KEY ("order_id") REFERENCES "maintenance_orders" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_maintenance_events_order" ON "maintenance_order_events" ("order_id", "changed_at")')

    await queryRunner.query(`
      CREATE TABLE "maintenance_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "equipment_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "order_code" varchar(20) NOT NULL,
        "order_type" varchar(12) NOT NULL,
        "outcome" varchar(12) NOT NULL,
        "title" varchar(200) NOT NULL,
        "detail" varchar(2000),
        "started_at" timestamptz,
        "closed_at" timestamptz NOT NULL,
        "downtime_minutes" integer NOT NULL DEFAULT 0,
        "total_cost" numeric(14,2) NOT NULL DEFAULT 0,
        "supplier_id" uuid,
        "performed_by" uuid,
        "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_maintenance_history_order" UNIQUE ("order_id"),
        CONSTRAINT "fk_maintenance_history_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_history_equipment" FOREIGN KEY ("equipment_id") REFERENCES "medical_equipment" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_maintenance_history_order" FOREIGN KEY ("order_id") REFERENCES "maintenance_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_maintenance_history_outcome" CHECK ("outcome" IN ('completed','cancelled'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_maintenance_history_equipment" ON "maintenance_history" ("equipment_id", "closed_at")')
    for (const table of ['maintenance_order_events', 'maintenance_history']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION prevent_modification()`
      )
    }

    for (const table of [
      'maintenance_settings',
      'maintenance_plans',
      'maintenance_orders',
      'maintenance_order_parts',
      'maintenance_order_checklist',
      'maintenance_order_events',
      'maintenance_history'
    ]) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Planes: equipo de la misma sede, proveedor activo y próxima fecha calculada ──
    await queryRunner.query(`
      CREATE FUNCTION maintenance_next_due(p_from date, p_unit text, p_value integer) RETURNS date LANGUAGE sql IMMUTABLE AS $$
        SELECT CASE WHEN p_unit = 'months' THEN (p_from + make_interval(months => p_value))::date ELSE p_from + p_value END
      $$
    `)
    await queryRunner.query(`
      CREATE FUNCTION maintenance_plan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE eq record; sup_status text;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los planes de mantenimiento no se eliminan (inactívelos)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'UPDATE' AND (NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" OR NEW."equipment_id" IS DISTINCT FROM OLD."equipment_id") THEN
          RAISE EXCEPTION 'El equipo, el hospital y la sede de un plan no pueden cambiar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          SELECT "tenant_id", "facility_id", "status" INTO eq FROM "medical_equipment" WHERE "id" = NEW."equipment_id";
          IF NOT FOUND OR eq."tenant_id" <> NEW."tenant_id" OR eq."facility_id" <> NEW."facility_id" THEN
            RAISE EXCEPTION 'El equipo no existe en esta sede' USING ERRCODE = 'restrict_violation';
          END IF;
          IF eq."status" = 'decommissioned' THEN
            RAISE EXCEPTION 'Un equipo dado de baja no admite planes de mantenimiento' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NEW."supplier_id" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id") THEN
          SELECT "status" INTO sup_status FROM "suppliers" WHERE "id" = NEW."supplier_id" AND "tenant_id" = NEW."tenant_id";
          IF sup_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'El proveedor debe existir y estar activo' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."next_due_on" IS NULL THEN
            NEW."next_due_on" := maintenance_next_due(coalesce(NEW."last_done_on", NEW."start_on"), NEW."frequency_unit", NEW."frequency_value");
          END IF;
        ELSIF (NEW."frequency_unit" IS DISTINCT FROM OLD."frequency_unit" OR NEW."frequency_value" IS DISTINCT FROM OLD."frequency_value")
              AND NEW."next_due_on" IS NOT DISTINCT FROM OLD."next_due_on" THEN
          NEW."next_due_on" := maintenance_next_due(coalesce(NEW."last_done_on", NEW."start_on"), NEW."frequency_unit", NEW."frequency_value");
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_plan_guard" BEFORE INSERT OR UPDATE OR DELETE ON "maintenance_plans" FOR EACH ROW EXECUTE FUNCTION maintenance_plan_guard()'
    )

    // ── Órdenes: validación, máquina de estados, costos y aprobación ──
    await queryRunner.query(`
      CREATE FUNCTION maintenance_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        eq record; plan record; sup_status text; threshold numeric; pending integer; parts numeric;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las órdenes de mantenimiento no se eliminan (cancélelas con un motivo)' USING ERRCODE = 'restrict_violation';
        END IF;

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'requested' THEN
            RAISE EXCEPTION 'Una orden de mantenimiento nueva debe iniciar como solicitada' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT "tenant_id", "facility_id", "status" INTO eq FROM "medical_equipment" WHERE "id" = NEW."equipment_id";
          IF NOT FOUND OR eq."tenant_id" <> NEW."tenant_id" OR eq."facility_id" <> NEW."facility_id" THEN
            RAISE EXCEPTION 'El equipo no existe en esta sede' USING ERRCODE = 'restrict_violation';
          END IF;
          IF eq."status" = 'decommissioned' THEN
            RAISE EXCEPTION 'Un equipo dado de baja no admite órdenes de mantenimiento' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."plan_id" IS NOT NULL THEN
            SELECT "tenant_id", "equipment_id", "status" INTO plan FROM "maintenance_plans" WHERE "id" = NEW."plan_id";
            IF NOT FOUND OR plan."tenant_id" <> NEW."tenant_id" OR plan."equipment_id" <> NEW."equipment_id" OR plan."status" <> 'active' THEN
              RAISE EXCEPTION 'El plan debe estar activo y ser del mismo equipo' USING ERRCODE = 'restrict_violation';
            END IF;
          END IF;
          IF NEW."approved_by" IS NOT NULL OR NEW."started_at" IS NOT NULL OR NEW."completed_at" IS NOT NULL THEN
            RAISE EXCEPTION 'Una orden nueva no puede traer aprobación ni tiempos de ejecución' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."supplier_id" IS NOT NULL THEN
            SELECT "status" INTO sup_status FROM "suppliers" WHERE "id" = NEW."supplier_id" AND "tenant_id" = NEW."tenant_id";
            IF sup_status IS DISTINCT FROM 'active' THEN
              RAISE EXCEPTION 'El proveedor debe existir y estar activo' USING ERRCODE = 'restrict_violation';
            END IF;
          END IF;
          NEW."parts_cost" := 0;
          NEW."total_cost" := NEW."labor_cost" + NEW."external_cost";
          NEW."downtime_minutes" := 0;
          RETURN NEW;
        END IF;

        -- UPDATE
        IF OLD."status" IN ('completed', 'cancelled') THEN
          RAISE EXCEPTION 'La orden % está % y ya no admite cambios', OLD."code", CASE OLD."status" WHEN 'completed' THEN 'completada' ELSE 'cancelada' END USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" OR NEW."code" IS DISTINCT FROM OLD."code"
           OR NEW."equipment_id" IS DISTINCT FROM OLD."equipment_id" OR NEW."plan_id" IS DISTINCT FROM OLD."plan_id"
           OR NEW."order_type" IS DISTINCT FROM OLD."order_type" OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by"
           OR NEW."requested_at" IS DISTINCT FROM OLD."requested_at" OR NEW."due_on" IS DISTINCT FROM OLD."due_on" THEN
          RAISE EXCEPTION 'La identidad de la orden (hospital, sede, código, equipo, plan, tipo, solicitante) no puede cambiar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."requires_downtime" IS DISTINCT FROM OLD."requires_downtime" AND OLD."status" = 'in_progress' THEN
          RAISE EXCEPTION 'No se puede cambiar la inactividad de una orden en curso' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."supplier_id" IS NOT NULL AND NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id" THEN
          SELECT "status" INTO sup_status FROM "suppliers" WHERE "id" = NEW."supplier_id" AND "tenant_id" = NEW."tenant_id";
          IF sup_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'El proveedor debe existir y estar activo' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF OLD."status" = 'requested' AND NEW."status" = 'requested' AND
           (NEW."labor_cost" <> OLD."labor_cost" OR NEW."external_cost" <> OLD."external_cost" OR NEW."approved_by" IS DISTINCT FROM OLD."approved_by") THEN
          RAISE EXCEPTION 'Los costos y la aprobación se registran cuando la orden está programada o en curso' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."approved_by" IS DISTINCT FROM OLD."approved_by" AND NEW."approved_by" IS NOT NULL THEN
          NEW."approved_at" := clock_timestamp();
        END IF;

        SELECT coalesce(sum("line_cost"), 0) INTO parts FROM "maintenance_order_parts" WHERE "order_id" = NEW."id";
        NEW."parts_cost" := parts;
        NEW."total_cost" := NEW."labor_cost" + NEW."external_cost" + parts;

        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF NOT (
               (OLD."status" = 'requested'   AND NEW."status" IN ('scheduled', 'cancelled'))
            OR (OLD."status" = 'scheduled'   AND NEW."status" IN ('in_progress', 'cancelled'))
            OR (OLD."status" = 'in_progress' AND NEW."status" IN ('completed', 'cancelled'))
          ) THEN
            RAISE EXCEPTION 'Transición de orden inválida: de % a %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;

          IF NEW."status" = 'scheduled' THEN
            IF NEW."scheduled_for" IS NULL OR (NEW."assigned_user_id" IS NULL AND NEW."supplier_id" IS NULL) THEN
              RAISE EXCEPTION 'Para programar se requiere fecha y un responsable (técnico interno o proveedor externo)' USING ERRCODE = 'restrict_violation';
            END IF;
          ELSIF NEW."status" = 'in_progress' THEN
            IF NEW."assigned_user_id" IS NULL AND NEW."supplier_id" IS NULL THEN
              RAISE EXCEPTION 'La orden no tiene responsable asignado' USING ERRCODE = 'restrict_violation';
            END IF;
            NEW."started_at" := clock_timestamp();
            NEW."started_by" := NEW."status_changed_by";
          ELSIF NEW."status" = 'completed' THEN
            IF NEW."started_at" IS NULL THEN
              RAISE EXCEPTION 'La orden no fue iniciada' USING ERRCODE = 'restrict_violation';
            END IF;
            IF length(btrim(coalesce(NEW."resolution", ''))) = 0 THEN
              RAISE EXCEPTION 'Para completar se requiere la descripción de lo realizado' USING ERRCODE = 'restrict_violation';
            END IF;
            SELECT count(*) INTO pending FROM "maintenance_order_checklist" WHERE "order_id" = NEW."id" AND "is_required" AND NOT "is_done";
            IF pending > 0 THEN
              RAISE EXCEPTION 'Faltan % actividad(es) obligatoria(s) del checklist por completar', pending USING ERRCODE = 'restrict_violation';
            END IF;
            NEW."completed_at" := clock_timestamp();
            NEW."completed_by" := NEW."status_changed_by";
            NEW."downtime_minutes" := CASE WHEN NEW."requires_downtime" THEN ceil(extract(epoch FROM (NEW."completed_at" - NEW."started_at")) / 60.0)::integer ELSE 0 END;
            SELECT "high_cost_threshold" INTO threshold FROM "maintenance_settings" WHERE "tenant_id" = NEW."tenant_id";
            IF threshold IS NOT NULL AND NEW."total_cost" > threshold THEN
              IF NEW."approved_by" IS NULL OR NEW."approved_total" < NEW."total_cost" THEN
                RAISE EXCEPTION 'El costo total (%) supera el tope de %; requiere la aprobación vigente de otra persona', NEW."total_cost", threshold USING ERRCODE = 'restrict_violation';
              END IF;
              IF NEW."approved_by" = NEW."completed_by" THEN
                RAISE EXCEPTION 'Quien aprueba el costo no puede ser quien completa la orden' USING ERRCODE = 'restrict_violation';
              END IF;
            END IF;
          ELSIF NEW."status" = 'cancelled' THEN
            IF length(btrim(coalesce(NEW."cancel_reason", ''))) = 0 THEN
              RAISE EXCEPTION 'Para cancelar se requiere un motivo' USING ERRCODE = 'restrict_violation';
            END IF;
            NEW."cancelled_at" := clock_timestamp();
            NEW."cancelled_by" := NEW."status_changed_by";
          END IF;
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_order_guard" BEFORE INSERT OR UPDATE OR DELETE ON "maintenance_orders" FOR EACH ROW EXECUTE FUNCTION maintenance_order_guard()'
    )

    // ── Efectos de la transición: estado del equipo, eventos, historial inmutable y avance del plan ──
    await queryRunner.query(`
      CREATE FUNCTION maintenance_order_effects() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE affected integer; reason text;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          INSERT INTO "maintenance_order_events" ("tenant_id", "order_id", "from_status", "to_status", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", NULL, NEW."status", 'Solicitud', NEW."requested_by");
          RETURN NULL;
        END IF;
        IF NEW."status" IS NOT DISTINCT FROM OLD."status" THEN
          RETURN NULL;
        END IF;
        reason := CASE NEW."status" WHEN 'cancelled' THEN NEW."cancel_reason" WHEN 'completed' THEN NEW."resolution" ELSE NULL END;
        INSERT INTO "maintenance_order_events" ("tenant_id", "order_id", "from_status", "to_status", "reason", "changed_by")
        VALUES (NEW."tenant_id", NEW."id", OLD."status", NEW."status", reason, NEW."status_changed_by");

        IF NEW."requires_downtime" THEN
          IF NEW."status" = 'in_progress' THEN
            UPDATE "medical_equipment" SET "status" = 'in_maintenance', "change_reason" = 'Mantenimiento ' || NEW."code", "changed_by" = NEW."status_changed_by" WHERE "id" = NEW."equipment_id" AND "tenant_id" = NEW."tenant_id" AND "status" = 'active';
            GET DIAGNOSTICS affected = ROW_COUNT;
            IF affected = 0 THEN
              RAISE EXCEPTION 'El equipo no está activo; no se puede iniciar un mantenimiento con inactividad' USING ERRCODE = 'restrict_violation';
            END IF;
          ELSIF OLD."status" = 'in_progress' AND NEW."status" IN ('completed', 'cancelled') THEN
            UPDATE "medical_equipment" SET "status" = 'active', "change_reason" = 'Fin de mantenimiento ' || NEW."code", "changed_by" = NEW."status_changed_by" WHERE "id" = NEW."equipment_id" AND "tenant_id" = NEW."tenant_id" AND "status" = 'in_maintenance';
          END IF;
        END IF;

        IF NEW."status" IN ('completed', 'cancelled') THEN
          INSERT INTO "maintenance_history" ("tenant_id", "facility_id", "equipment_id", "order_id", "order_code", "order_type", "outcome", "title", "detail",
            "started_at", "closed_at", "downtime_minutes", "total_cost", "supplier_id", "performed_by")
          VALUES (NEW."tenant_id", NEW."facility_id", NEW."equipment_id", NEW."id", NEW."code", NEW."order_type", NEW."status", NEW."title", reason,
            NEW."started_at", coalesce(NEW."completed_at", NEW."cancelled_at"), NEW."downtime_minutes", NEW."total_cost", NEW."supplier_id",
            coalesce(NEW."assigned_user_id", NEW."status_changed_by"));
        END IF;

        IF NEW."status" = 'completed' AND NEW."plan_id" IS NOT NULL THEN
          UPDATE "maintenance_plans" SET "last_done_on" = NEW."completed_at"::date,
            "next_due_on" = maintenance_next_due(NEW."completed_at"::date, "frequency_unit", "frequency_value")
          WHERE "id" = NEW."plan_id";
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_order_effects" AFTER INSERT OR UPDATE ON "maintenance_orders" FOR EACH ROW EXECUTE FUNCTION maintenance_order_effects()'
    )

    // ── Repuestos y checklist: solo mientras la orden esté abierta ──
    await queryRunner.query(`
      CREATE FUNCTION maintenance_part_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE ord record; target uuid;
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          RAISE EXCEPTION 'Las líneas de repuestos no se modifican (elimínelas y vuelva a registrarlas)' USING ERRCODE = 'restrict_violation';
        END IF;
        target := CASE WHEN TG_OP = 'DELETE' THEN OLD."order_id" ELSE NEW."order_id" END;
        SELECT "tenant_id", "status", "code" INTO ord FROM "maintenance_orders" WHERE "id" = target FOR UPDATE;
        IF ord."status" NOT IN ('scheduled', 'in_progress') THEN
          RAISE EXCEPTION 'Los repuestos solo se registran con la orden % programada o en curso', ord."code" USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' AND ord."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La orden pertenece a otro hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_part_guard" BEFORE INSERT OR UPDATE OR DELETE ON "maintenance_order_parts" FOR EACH ROW EXECUTE FUNCTION maintenance_part_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION maintenance_part_totals() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target uuid;
      BEGIN
        target := CASE WHEN TG_OP = 'DELETE' THEN OLD."order_id" ELSE NEW."order_id" END;
        UPDATE "maintenance_orders" SET "updated_at" = now() WHERE "id" = target;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_part_totals" AFTER INSERT OR DELETE ON "maintenance_order_parts" FOR EACH ROW EXECUTE FUNCTION maintenance_part_totals()'
    )

    await queryRunner.query(`
      CREATE FUNCTION maintenance_checklist_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE ord record; target uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las actividades del checklist no se eliminan' USING ERRCODE = 'restrict_violation';
        END IF;
        target := NEW."order_id";
        SELECT "tenant_id", "status", "code" INTO ord FROM "maintenance_orders" WHERE "id" = target FOR SHARE;
        IF TG_OP = 'INSERT' THEN
          IF ord."tenant_id" <> NEW."tenant_id" OR ord."status" NOT IN ('requested', 'scheduled', 'in_progress') THEN
            RAISE EXCEPTION 'No se pueden agregar actividades a la orden %', ord."code" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."is_done" THEN
            RAISE EXCEPTION 'Una actividad nueva no puede iniciar como hecha' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."order_id" IS DISTINCT FROM OLD."order_id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."position" IS DISTINCT FROM OLD."position"
           OR NEW."description" IS DISTINCT FROM OLD."description" OR NEW."is_required" IS DISTINCT FROM OLD."is_required" THEN
          RAISE EXCEPTION 'Solo se puede marcar el avance de una actividad (hecha y notas)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF ord."status" <> 'in_progress' THEN
          RAISE EXCEPTION 'El checklist solo se diligencia con la orden % en curso', ord."code" USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_maintenance_checklist_guard" BEFORE INSERT OR UPDATE OR DELETE ON "maintenance_order_checklist" FOR EACH ROW EXECUTE FUNCTION maintenance_checklist_guard()'
    )

    // ── Permisos y grants ──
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
          GRANT SELECT, INSERT, UPDATE ON "maintenance_settings", "maintenance_plans", "maintenance_orders", "maintenance_order_checklist" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "maintenance_order_parts" TO hospital_app;
          GRANT SELECT, INSERT ON "maintenance_order_events", "maintenance_history" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "maintenance_settings", "maintenance_plans", "maintenance_orders", "maintenance_order_checklist" FROM hospital_app;
          REVOKE TRUNCATE ON "maintenance_order_parts" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "maintenance_order_events", "maintenance_history" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const trigger of [
      ['maintenance_order_checklist', 'trg_maintenance_checklist_guard'],
      ['maintenance_order_parts', 'trg_maintenance_part_totals'],
      ['maintenance_order_parts', 'trg_maintenance_part_guard'],
      ['maintenance_orders', 'trg_maintenance_order_effects'],
      ['maintenance_orders', 'trg_maintenance_order_guard'],
      ['maintenance_plans', 'trg_maintenance_plan_guard']
    ]) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS "${trigger[1]}" ON "${trigger[0]}"`)
    }
    for (const fn of [
      'maintenance_checklist_guard()',
      'maintenance_part_totals()',
      'maintenance_part_guard()',
      'maintenance_order_effects()',
      'maintenance_order_guard()',
      'maintenance_plan_guard()',
      'maintenance_next_due(date, text, integer)'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
    for (const table of [
      'maintenance_history',
      'maintenance_order_events',
      'maintenance_order_checklist',
      'maintenance_order_parts',
      'maintenance_orders',
      'maintenance_plans',
      'maintenance_settings'
    ]) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'maintenance_order'`)
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
  }
}
