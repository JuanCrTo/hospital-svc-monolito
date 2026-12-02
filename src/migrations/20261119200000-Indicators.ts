import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['indicator:read', 'Consultar definiciones, metas, valores calculados, series, tendencias y alertas de indicadores de gestión'],
  ['indicator:write', 'Definir indicadores y fijar metas y umbrales de semáforo (verde/amarillo/rojo)'],
  ['indicator:run', 'Calcular los valores de los indicadores de un periodo (cálculo idempotente)']
]

const GRANTS: Record<string, string[]> = {
  tenant_admin: ['indicator:read', 'indicator:write', 'indicator:run'],
  medical_director: ['indicator:read'],
  executive_manager: ['indicator:read', 'indicator:write'],
  quality_auditor: ['indicator:read', 'indicator:run']
}

/** Fuentes registradas en código (conjunto cerrado): agregar una exige migración y código. */
const SOURCES = [
  'appointment_no_show_rate',
  'bed_occupancy',
  'lab_tat_hours',
  'overdue_receivables_pct',
  'shift_coverage_pct',
  'preventive_maintenance_compliance_pct',
  'purchase_delivery_compliance_pct'
]
const FINANCIAL_SOURCES = ['overdue_receivables_pct']

const TABLES = ['indicator_definitions', 'indicator_targets', 'indicator_snapshots']

/**
 * Indicadores de gestión, con las reglas críticas en la BD:
 * - Definiciones por hospital sobre una FUENTE de un conjunto cerrado (CHECK); código, fuente, unidad, sentido y condición
 *   financiera son inmutables (cambiarlos corrompería la serie histórica); no se borran, se inactivan.
 * - Metas/umbrales por hospital o sede con vigencia: solo se insertan (historial inmutable); la meta efectiva es la más reciente
 *   vigente al cierre del periodo, la de la sede antes que la del hospital. Orden de umbrales validado según el sentido.
 * - Valores calculados por periodo, inmutables, únicos por (definición, sede, periodo): el cálculo es idempotente. La BD resuelve
 *   la meta y el semáforo (función pura indicator_status) al insertar: el cliente no puede fijar el estado.
 */
export class Indicators20261119200000 implements MigrationInterface {
  name = 'Indicators20261119200000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql)
    const list = (items: string[]) => items.map(i => `'${i}'`).join(',')

    await q(`
      CREATE TABLE "indicator_definitions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(200) NOT NULL,
        "description" varchar(1000),
        "source" varchar(60) NOT NULL,
        "unit" varchar(20) NOT NULL,
        "good_direction" varchar(10) NOT NULL,
        "is_financial" boolean NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_indicator_definitions_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "uq_indicator_definitions_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_indicator_definitions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_definitions_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_indicator_definitions_code" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_]{1,39}$'),
        CONSTRAINT "chk_indicator_definitions_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_indicator_definitions_source" CHECK ("source" IN (${list(SOURCES)})),
        CONSTRAINT "chk_indicator_definitions_unit" CHECK ("unit" IN ('percent','hours','count','ratio')),
        CONSTRAINT "chk_indicator_definitions_direction" CHECK ("good_direction" IN ('higher','lower')),
        CONSTRAINT "chk_indicator_definitions_financial" CHECK ("is_financial" = ("source" IN (${list(FINANCIAL_SOURCES)})))
      )
    `)

    await q(`
      CREATE TABLE "indicator_targets" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "definition_id" uuid NOT NULL,
        "facility_id" uuid,
        "valid_from" date NOT NULL,
        "green_threshold" numeric(14,4) NOT NULL,
        "yellow_threshold" numeric(14,4) NOT NULL,
        "target_value" numeric(14,4),
        "notes" varchar(500),
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_indicator_targets_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_targets_definition" FOREIGN KEY ("definition_id", "tenant_id") REFERENCES "indicator_definitions" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_targets_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_targets_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL
      )
    `)
    await q(
      `CREATE UNIQUE INDEX "uq_indicator_targets_scope_from" ON "indicator_targets" ("definition_id", COALESCE("facility_id", '00000000-0000-0000-0000-000000000000'::uuid), "valid_from")`
    )
    await q('CREATE INDEX "idx_indicator_targets_lookup" ON "indicator_targets" ("tenant_id", "definition_id", "valid_from" DESC)')

    await q(`
      CREATE TABLE "indicator_snapshots" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "definition_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "period_start" date NOT NULL,
        "period_end" date NOT NULL,
        "value" numeric(18,4),
        "numerator" numeric(18,4),
        "denominator" numeric(18,4),
        "good_direction" varchar(10) NOT NULL,
        "target_id" uuid,
        "green_threshold" numeric(14,4),
        "yellow_threshold" numeric(14,4),
        "status" varchar(10) NOT NULL,
        "calculated_by" uuid,
        "calculated_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_indicator_snapshots_period" UNIQUE ("definition_id", "facility_id", "period_start", "period_end"),
        CONSTRAINT "fk_indicator_snapshots_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_snapshots_definition" FOREIGN KEY ("definition_id", "tenant_id") REFERENCES "indicator_definitions" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_snapshots_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_snapshots_target" FOREIGN KEY ("target_id") REFERENCES "indicator_targets" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_indicator_snapshots_calculated_by" FOREIGN KEY ("calculated_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_indicator_snapshots_period" CHECK ("period_end" >= "period_start"),
        CONSTRAINT "chk_indicator_snapshots_status" CHECK ("status" IN ('green','yellow','red','no_data','no_target')),
        CONSTRAINT "chk_indicator_snapshots_denominator" CHECK ("denominator" IS NULL OR "denominator" >= 0)
      )
    `)
    await q('CREATE INDEX "idx_indicator_snapshots_series" ON "indicator_snapshots" ("tenant_id", "definition_id", "facility_id", "period_end" DESC)')
    await q(`CREATE INDEX "idx_indicator_snapshots_red" ON "indicator_snapshots" ("tenant_id", "period_end" DESC) WHERE "status" = 'red'`)

    for (const table of TABLES) {
      await q(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await q(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Semáforo: función pura (la BD y la app usan la misma regla) ──
    await q(`
      CREATE FUNCTION indicator_status(p_direction text, p_value numeric, p_green numeric, p_yellow numeric) RETURNS text
      LANGUAGE sql IMMUTABLE AS $$
        SELECT CASE
          WHEN p_value IS NULL THEN 'no_data'
          WHEN p_green IS NULL OR p_yellow IS NULL THEN 'no_target'
          WHEN p_direction = 'higher' THEN CASE WHEN p_value >= p_green THEN 'green' WHEN p_value >= p_yellow THEN 'yellow' ELSE 'red' END
          ELSE CASE WHEN p_value <= p_green THEN 'green' WHEN p_value <= p_yellow THEN 'yellow' ELSE 'red' END
        END
      $$
    `)

    await q(`
      CREATE FUNCTION indicator_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'El registro de % es histórico e inmutable (no se modifica ni se elimina)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
      END
      $$
    `)
    for (const table of ['indicator_targets', 'indicator_snapshots']) {
      await q(`CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION indicator_immutable()`)
      await q(`CREATE TRIGGER "trg_${table}_no_truncate" BEFORE TRUNCATE ON "${table}" FOR EACH STATEMENT EXECUTE FUNCTION indicator_immutable()`)
    }

    await q(`
      CREATE FUNCTION indicator_definition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las definiciones de indicadores no se eliminan (inactívelas)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code"
           OR NEW."source" IS DISTINCT FROM OLD."source" OR NEW."unit" IS DISTINCT FROM OLD."unit"
           OR NEW."good_direction" IS DISTINCT FROM OLD."good_direction" OR NEW."is_financial" IS DISTINCT FROM OLD."is_financial" THEN
          RAISE EXCEPTION 'El código, la fuente, la unidad y el sentido de un indicador no se pueden cambiar (cree otro indicador)' USING ERRCODE = 'restrict_violation';
        END IF;
        NEW."updated_at" := clock_timestamp();
        RETURN NEW;
      END
      $$
    `)
    await q(
      `CREATE TRIGGER "trg_indicator_definition_guard" BEFORE UPDATE OR DELETE ON "indicator_definitions" FOR EACH ROW EXECUTE FUNCTION indicator_definition_guard()`
    )

    await q(`
      CREATE FUNCTION indicator_target_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        def "indicator_definitions"%ROWTYPE;
      BEGIN
        SELECT * INTO def FROM "indicator_definitions" WHERE "id" = NEW."definition_id" AND "tenant_id" = NEW."tenant_id" FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'La definición del indicador no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT def."active" THEN
          RAISE EXCEPTION 'No se pueden fijar metas a un indicador inactivo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."facility_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "facilities" f WHERE f."id" = NEW."facility_id" AND f."tenant_id" = NEW."tenant_id") THEN
          RAISE EXCEPTION 'La sede no pertenece al hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF def."good_direction" = 'higher' AND NEW."green_threshold" < NEW."yellow_threshold" THEN
          RAISE EXCEPTION 'En un indicador donde mayor es mejor, el umbral verde debe ser mayor o igual al amarillo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF def."good_direction" = 'lower' AND NEW."green_threshold" > NEW."yellow_threshold" THEN
          RAISE EXCEPTION 'En un indicador donde menor es mejor, el umbral verde debe ser menor o igual al amarillo' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(`CREATE TRIGGER "trg_indicator_target_guard" BEFORE INSERT ON "indicator_targets" FOR EACH ROW EXECUTE FUNCTION indicator_target_guard()`)

    await q(`
      CREATE FUNCTION indicator_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        def "indicator_definitions"%ROWTYPE;
        tgt "indicator_targets"%ROWTYPE;
      BEGIN
        SELECT * INTO def FROM "indicator_definitions" WHERE "id" = NEW."definition_id" AND "tenant_id" = NEW."tenant_id" FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'La definición del indicador no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT def."active" THEN
          RAISE EXCEPTION 'No se calculan valores de un indicador inactivo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM "facilities" f WHERE f."id" = NEW."facility_id" AND f."tenant_id" = NEW."tenant_id") THEN
          RAISE EXCEPTION 'La sede no pertenece al hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        NEW."good_direction" := def."good_direction";
        SELECT t.* INTO tgt FROM "indicator_targets" t
         WHERE t."definition_id" = NEW."definition_id" AND t."tenant_id" = NEW."tenant_id" AND t."valid_from" <= NEW."period_end"
           AND (t."facility_id" = NEW."facility_id" OR t."facility_id" IS NULL)
         ORDER BY (t."facility_id" IS NOT NULL) DESC, t."valid_from" DESC LIMIT 1;
        IF FOUND THEN
          NEW."target_id" := tgt."id";
          NEW."green_threshold" := tgt."green_threshold";
          NEW."yellow_threshold" := tgt."yellow_threshold";
        ELSE
          NEW."target_id" := NULL;
          NEW."green_threshold" := NULL;
          NEW."yellow_threshold" := NULL;
        END IF;
        NEW."status" := indicator_status(NEW."good_direction", NEW."value", NEW."green_threshold", NEW."yellow_threshold");
        NEW."calculated_at" := clock_timestamp();
        RETURN NEW;
      END
      $$
    `)
    await q(
      `CREATE TRIGGER "trg_indicator_snapshot_guard" BEFORE INSERT ON "indicator_snapshots" FOR EACH ROW EXECUTE FUNCTION indicator_snapshot_guard()`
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
    await q(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "indicator_definitions" TO hospital_app;
          GRANT SELECT, INSERT ON "indicator_targets", "indicator_snapshots" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "indicator_definitions" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "indicator_targets", "indicator_snapshots" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([c]) => c)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query('DROP TABLE IF EXISTS "indicator_snapshots"')
    await queryRunner.query('DROP TABLE IF EXISTS "indicator_targets"')
    await queryRunner.query('DROP TABLE IF EXISTS "indicator_definitions"')
    for (const fn of [
      'indicator_snapshot_guard()',
      'indicator_target_guard()',
      'indicator_definition_guard()',
      'indicator_immutable()',
      'indicator_status(text, numeric, numeric, numeric)'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
  }
}
