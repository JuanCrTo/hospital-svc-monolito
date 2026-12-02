import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`
const NIL = `'00000000-0000-0000-0000-000000000000'::uuid`

const PERMISSIONS: Array<[string, string]> = [
  ['catalog:read', 'Consultar los catálogos administrativos (motivos, tipos, parentescos, canales…) y su historial'],
  ['catalog:write', 'Crear tipos de catálogo propios, agregar, modificar, inactivar e importar ítems de catálogo']
]

const GRANTS: Record<string, string[]> = {
  tenant_admin: ['catalog:read', 'catalog:write']
}

/** Definiciones de catálogo de SISTEMA (solo estructura: sin ítems; cada hospital agrega los suyos). */
const SYSTEM_TYPES: Array<[string, string, string]> = [
  ['identification_type', 'Tipos de documento de identidad', 'Documentos con los que se identifica una persona'],
  ['relationship', 'Parentescos', 'Relación de un acompañante, responsable o contacto con el paciente'],
  ['cancellation_reason', 'Motivos de cancelación', 'Motivos para cancelar citas, órdenes y otros trámites'],
  ['inventory_adjustment_reason', 'Motivos de ajuste de inventario', 'Motivos para ajustar existencias de inventario'],
  ['claim_denial_reason', 'Motivos de glosa', 'Causales de glosa del Manual Único de Glosas'],
  ['discharge_reason', 'Motivos de egreso', 'Causas de egreso hospitalario'],
  ['novelty_type', 'Tipos de novedad', 'Novedades laborales y de turnos (incapacidad, permiso, cambio…)'],
  ['contact_channel', 'Canales de contacto', 'Canales por los que se contacta o atiende al paciente'],
  ['pqrs_channel', 'Canales de PQRS', 'Canales de recepción de peticiones, quejas, reclamos y sugerencias']
]

/**
 * Catálogos administrativos con las reglas críticas en la BD:
 * - Tipos de sistema (globales, `tenant_id` NULL) inmutables: solo se les agregan ítems; los hospitales pueden crear tipos propios.
 * - Ítems globales (del sistema, solo lectura para los hospitales) + ítems del hospital: código único por tipo y hospital
 *   (y sin chocar con un ítem global), en mayúsculas y conforme al patrón del tipo (validado por trigger).
 * - Los ítems no se borran: se inactivan con motivo; identidad (hospital, tipo, código) inmutable; vigencia coherente.
 * - Historial inmutable de cada cambio (escrito por trigger, incluso con SQL directo) e importaciones inmutables.
 * - `catalog_item_is_valid` / `catalog_assert_item`: punto de integración para que otros módulos validen contra el catálogo.
 */
export class Catalogs20261119110000 implements MigrationInterface {
  name = 'Catalogs20261119110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "catalog_types" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid,
        "code" varchar(50) NOT NULL,
        "name" varchar(150) NOT NULL,
        "description" varchar(500),
        "is_system" boolean NOT NULL DEFAULT false,
        "code_pattern" varchar(120) NOT NULL DEFAULT '^[A-Z0-9][A-Z0-9_.-]{0,39}$',
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_catalog_types_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_types_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_catalog_types_code" CHECK ("code" ~ '^[a-z][a-z0-9_]{1,49}$' AND "code" <> 'types'),
        CONSTRAINT "chk_catalog_types_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_catalog_types_scope" CHECK ("is_system" = ("tenant_id" IS NULL)),
        CONSTRAINT "chk_catalog_types_pattern" CHECK (left("code_pattern", 1) = '^' AND right("code_pattern", 1) = '$' AND length("code_pattern") >= 3)
      )
    `)
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_catalog_types_code" ON "catalog_types" (coalesce("tenant_id", ${NIL}), "code")`)

    await queryRunner.query(`
      CREATE TABLE "catalog_imports" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "type_id" uuid NOT NULL,
        "imported_by" uuid NOT NULL,
        "file_sha256" char(64) NOT NULL,
        "rows_total" integer NOT NULL,
        "created_count" integer NOT NULL,
        "updated_count" integer NOT NULL,
        "unchanged_count" integer NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_catalog_imports_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_imports_type" FOREIGN KEY ("type_id") REFERENCES "catalog_types" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_imports_user" FOREIGN KEY ("imported_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_catalog_imports_counts" CHECK ("rows_total" > 0 AND "created_count" >= 0 AND "updated_count" >= 0 AND "unchanged_count" >= 0
          AND "created_count" + "updated_count" + "unchanged_count" = "rows_total")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_catalog_imports_type" ON "catalog_imports" ("tenant_id", "type_id", "created_at")')

    await queryRunner.query(`
      CREATE TABLE "catalog_items" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid,
        "type_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(200) NOT NULL,
        "description" varchar(500),
        "sort_order" integer NOT NULL DEFAULT 0,
        "valid_from" date NOT NULL DEFAULT CURRENT_DATE,
        "valid_to" date,
        "is_active" boolean NOT NULL DEFAULT true,
        "change_reason" varchar(300),
        "change_source" varchar(10) NOT NULL DEFAULT 'manual',
        "change_import_id" uuid,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_catalog_items_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_items_type" FOREIGN KEY ("type_id") REFERENCES "catalog_types" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_items_import" FOREIGN KEY ("change_import_id") REFERENCES "catalog_imports" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_items_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "fk_catalog_items_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_catalog_items_code" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_.-]{0,39}$'),
        CONSTRAINT "chk_catalog_items_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_catalog_items_dates" CHECK ("valid_to" IS NULL OR "valid_to" >= "valid_from"),
        CONSTRAINT "chk_catalog_items_order" CHECK ("sort_order" BETWEEN -100000 AND 100000),
        CONSTRAINT "chk_catalog_items_source" CHECK ("change_source" IN ('manual','import'))
      )
    `)
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_catalog_items_code" ON "catalog_items" ("type_id", coalesce("tenant_id", ${NIL}), "code")`)
    await queryRunner.query('CREATE INDEX "idx_catalog_items_search" ON "catalog_items" ("type_id", "tenant_id", "is_active", "sort_order", "name")')

    await queryRunner.query(`
      CREATE TABLE "catalog_item_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid,
        "item_id" uuid NOT NULL,
        "type_id" uuid NOT NULL,
        "action" varchar(12) NOT NULL,
        "source" varchar(10) NOT NULL,
        "import_id" uuid,
        "before_data" jsonb,
        "after_data" jsonb NOT NULL,
        "reason" varchar(300),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_catalog_item_history_item" FOREIGN KEY ("item_id") REFERENCES "catalog_items" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_catalog_item_history_import" FOREIGN KEY ("import_id") REFERENCES "catalog_imports" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_catalog_item_history_action" CHECK ("action" IN ('create','update','activate','deactivate'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_catalog_item_history_item" ON "catalog_item_history" ("item_id", "changed_at")')
    for (const table of ['catalog_item_history', 'catalog_imports']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION prevent_modification()`
      )
    }

    // ── RLS: los registros globales (tenant_id NULL) los ven todos los hospitales pero solo la plataforma los escribe ──
    for (const table of ['catalog_types', 'catalog_items']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR "tenant_id" IS NULL OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }
    for (const table of ['catalog_item_history', 'catalog_imports']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Guardián del tipo: patrón compilable, sin choques con tipos de sistema, tipos de sistema inmutables ──
    await queryRunner.query(`
      CREATE FUNCTION catalog_types_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los tipos de catálogo no se eliminan; inactívelos' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF OLD."is_system" THEN
            RAISE EXCEPTION 'El tipo de catálogo % es del sistema y no se puede modificar; solo se le agregan ítems', OLD."code" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code"
             OR NEW."is_system" IS DISTINCT FROM OLD."is_system" OR NEW."code_pattern" IS DISTINCT FROM OLD."code_pattern" THEN
            RAISE EXCEPTION 'El código, el patrón y el alcance de un tipo de catálogo no se pueden modificar' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."updated_at" := now();
          RETURN NEW;
        END IF;
        BEGIN
          PERFORM '' ~ NEW."code_pattern";
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION 'El patrón de códigos no es una expresión regular válida' USING ERRCODE = 'restrict_violation';
        END;
        IF NOT NEW."is_system" AND EXISTS (SELECT 1 FROM "catalog_types" t WHERE t."is_system" AND t."code" = NEW."code") THEN
          RAISE EXCEPTION 'El código % ya lo usa un tipo de catálogo del sistema', NEW."code" USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_catalog_types_guard" BEFORE INSERT OR UPDATE OR DELETE ON "catalog_types" FOR EACH ROW EXECUTE FUNCTION catalog_types_guard()'
    )

    // ── Guardián del ítem: coherencia con el tipo, patrón, sin duplicar globales, identidad inmutable, sin borrar ──
    await queryRunner.query(`
      CREATE FUNCTION catalog_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE t record;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los ítems de catálogo no se eliminan; inactívelos con un motivo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          SELECT * INTO t FROM "catalog_types" WHERE "id" = NEW."type_id";
          IF NOT FOUND THEN
            RAISE EXCEPTION 'El tipo de catálogo no existe' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NOT t."is_active" THEN
            RAISE EXCEPTION 'El tipo de catálogo % está inactivo y no admite ítems nuevos', t."code" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NOT t."is_system" AND NEW."tenant_id" IS DISTINCT FROM t."tenant_id" THEN
            RAISE EXCEPTION 'Un tipo de catálogo propio solo admite ítems de su hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."code" !~ t."code_pattern" THEN
            RAISE EXCEPTION 'El código % no cumple el patrón del catálogo % (%)', NEW."code", t."code", t."code_pattern" USING ERRCODE = 'restrict_violation';
          END IF;
          IF EXISTS (SELECT 1 FROM "catalog_items" i WHERE i."type_id" = NEW."type_id" AND i."code" = NEW."code"
                       AND i."tenant_id" IS DISTINCT FROM NEW."tenant_id" AND (i."tenant_id" IS NULL OR NEW."tenant_id" IS NULL)) THEN
            RAISE EXCEPTION 'El código % ya existe como ítem global del sistema en el catálogo %', NEW."code", t."code" USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."type_id" <> OLD."type_id" OR NEW."code" <> OLD."code"
           OR NEW."created_at" <> OLD."created_at" THEN
          RAISE EXCEPTION 'El tipo, el código y el hospital de un ítem de catálogo no se pueden modificar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."is_active" <> OLD."is_active" AND length(btrim(coalesce(NEW."change_reason", ''))) = 0 THEN
          RAISE EXCEPTION 'Inactivar o reactivar un ítem de catálogo exige un motivo' USING ERRCODE = 'restrict_violation';
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_catalog_items_guard" BEFORE INSERT OR UPDATE OR DELETE ON "catalog_items" FOR EACH ROW EXECUTE FUNCTION catalog_items_guard()'
    )

    // ── Historial inmutable: lo escribe la BD en cada alta o cambio real (también con SQL directo) ──
    await queryRunner.query(`
      CREATE FUNCTION catalog_items_history_log() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        snap_new jsonb := jsonb_build_object('name', NEW."name", 'description', NEW."description", 'sortOrder', NEW."sort_order",
                                             'validFrom', NEW."valid_from", 'validTo', NEW."valid_to", 'isActive', NEW."is_active");
        snap_old jsonb;
        act text;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          INSERT INTO "catalog_item_history" ("tenant_id","item_id","type_id","action","source","import_id","before_data","after_data","reason","changed_by")
          VALUES (NEW."tenant_id", NEW."id", NEW."type_id", 'create', NEW."change_source", NEW."change_import_id", NULL, snap_new, NEW."change_reason",
                  coalesce(NEW."updated_by", NEW."created_by"));
          RETURN NULL;
        END IF;
        snap_old := jsonb_build_object('name', OLD."name", 'description', OLD."description", 'sortOrder', OLD."sort_order",
                                       'validFrom', OLD."valid_from", 'validTo', OLD."valid_to", 'isActive', OLD."is_active");
        IF snap_old = snap_new THEN RETURN NULL; END IF;
        act := CASE WHEN NEW."is_active" AND NOT OLD."is_active" THEN 'activate' WHEN NOT NEW."is_active" AND OLD."is_active" THEN 'deactivate' ELSE 'update' END;
        INSERT INTO "catalog_item_history" ("tenant_id","item_id","type_id","action","source","import_id","before_data","after_data","reason","changed_by")
        VALUES (NEW."tenant_id", NEW."id", NEW."type_id", act, NEW."change_source", NEW."change_import_id", snap_old, snap_new, NEW."change_reason", NEW."updated_by");
        RETURN NULL;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_catalog_items_history" AFTER INSERT OR UPDATE ON "catalog_items" FOR EACH ROW EXECUTE FUNCTION catalog_items_history_log()'
    )

    // ── Punto de integración: otros módulos validan códigos contra el catálogo (hospital del contexto + globales) ──
    await queryRunner.query(`
      CREATE FUNCTION catalog_item_is_valid(p_type text, p_code text, p_on date DEFAULT CURRENT_DATE) RETURNS boolean
      LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM "catalog_items" i JOIN "catalog_types" t ON t."id" = i."type_id"
          WHERE t."code" = p_type AND t."is_active" AND i."code" = upper(p_code) AND i."is_active"
            AND i."valid_from" <= p_on AND (i."valid_to" IS NULL OR i."valid_to" >= p_on)
            AND (i."tenant_id" IS NULL OR i."tenant_id" = ${TENANT})
        )
      $$
    `)
    await queryRunner.query(`
      CREATE FUNCTION catalog_assert_item(p_type text, p_code text, p_on date DEFAULT CURRENT_DATE) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT catalog_item_is_valid(p_type, p_code, p_on) THEN
          RAISE EXCEPTION 'El valor % no es un ítem vigente del catálogo %', p_code, p_type USING ERRCODE = 'restrict_violation';
        END IF;
      END $$
    `)

    // ── Estructura de los catálogos de sistema (sin ítems) ──
    for (const [code, name, description] of SYSTEM_TYPES) {
      await queryRunner.query(`INSERT INTO "catalog_types" ("tenant_id","code","name","description","is_system") VALUES (NULL,$1,$2,$3,true)`, [
        code,
        name,
        description
      ])
    }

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
          GRANT SELECT, INSERT, UPDATE ON "catalog_types", "catalog_items" TO hospital_app;
          GRANT SELECT, INSERT ON "catalog_item_history", "catalog_imports" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "catalog_types", "catalog_items" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "catalog_item_history", "catalog_imports" FROM hospital_app;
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
    for (const table of ['catalog_item_history', 'catalog_items', 'catalog_imports', 'catalog_types']) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}" CASCADE`)
    }
    for (const fn of [
      'catalog_assert_item(text, text, date)',
      'catalog_item_is_valid(text, text, date)',
      'catalog_items_history_log()',
      'catalog_items_guard()',
      'catalog_types_guard()'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
  }
}
