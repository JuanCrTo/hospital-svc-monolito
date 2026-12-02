import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['supplier:read', 'Consultar proveedores, contactos, documentos y evaluaciones'],
  ['supplier:write', 'Crear y modificar proveedores, contactos y documentos'],
  ['supplier:status', 'Inactivar, bloquear y reactivar proveedores'],
  ['supplier:evaluate', 'Evaluar proveedores'],
  ['supplier:banking', 'Consultar y registrar los datos bancarios de los proveedores (lectura auditada)']
]

const GRANTS: Record<string, string[]> = {
  tenant_admin: ['supplier:read', 'supplier:write', 'supplier:status', 'supplier:evaluate', 'supplier:banking'],
  contracts_manager: ['supplier:read', 'supplier:write', 'supplier:evaluate']
}

/**
 * Proveedores (catálogo, estado, documentos, evaluaciones), con las reglas críticas en la BD:
 * - NIT único por hospital y con dígito de verificación DIAN validado por la función `supplier_nit_dv`.
 * - Estados active ↔ inactive ↔ blocked con motivo obligatorio e historial inmutable; identidad (código, NIT) inmutable.
 * - Documentos con vencimiento (se anulan, no se borran) y evaluaciones inmutables con promedio calculado en la BD.
 * - `supplier_assert_active(uuid)`: lo usa Compras para impedir órdenes a proveedores que no estén activos.
 */
export class Suppliers20261118110000 implements MigrationInterface {
  name = 'Suppliers20261118110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION supplier_nit_dv(nit text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
      DECLARE
        weights integer[] := ARRAY[3,7,13,17,19,23,29,37,41,43,47,53,59,67,71];
        total integer := 0;
        i integer;
        r integer;
      BEGIN
        IF nit !~ '^[0-9]{6,15}$' THEN RETURN NULL; END IF;
        FOR i IN 1..length(nit) LOOP
          total := total + substr(nit, length(nit) - i + 1, 1)::integer * weights[i];
        END LOOP;
        r := total % 11;
        RETURN CASE WHEN r > 1 THEN (11 - r)::text ELSE r::text END;
      END $$
    `)

    await queryRunner.query(`
      CREATE TABLE "suppliers" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(20) NOT NULL,
        "name" varchar(200) NOT NULL,
        "trade_name" varchar(200),
        "tax_id" varchar(15) NOT NULL,
        "tax_id_dv" char(1) NOT NULL,
        "supplier_type" varchar(20) NOT NULL,
        "address" varchar(300),
        "city" varchar(100),
        "department_name" varchar(100),
        "country" varchar(100) NOT NULL DEFAULT 'Colombia',
        "phone" varchar(40),
        "email" varchar(200),
        "payment_terms_days" integer NOT NULL DEFAULT 0,
        "bank_name" varchar(100),
        "bank_account_type" varchar(20),
        "bank_account_number" varchar(40),
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "status_reason" varchar(500),
        "status_changed_at" timestamptz NOT NULL DEFAULT now(),
        "status_changed_by" uuid,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_suppliers_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "uq_suppliers_tenant_tax_id" UNIQUE ("tenant_id", "tax_id"),
        CONSTRAINT "uq_suppliers_identity" UNIQUE ("id", "tenant_id"),
        CONSTRAINT "fk_suppliers_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_suppliers_status_changed_by" FOREIGN KEY ("status_changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_suppliers_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_suppliers_code" CHECK ("code" ~ '^PRV-[0-9]{6,}$'),
        CONSTRAINT "chk_suppliers_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_suppliers_nit_dv" CHECK ("tax_id_dv" = supplier_nit_dv("tax_id")),
        CONSTRAINT "chk_suppliers_type" CHECK ("supplier_type" IN ('medicamentos','insumos','equipos','servicios')),
        CONSTRAINT "chk_suppliers_status" CHECK ("status" IN ('active','inactive','blocked')),
        CONSTRAINT "chk_suppliers_terms" CHECK ("payment_terms_days" BETWEEN 0 AND 365),
        CONSTRAINT "chk_suppliers_bank_type" CHECK ("bank_account_type" IS NULL OR "bank_account_type" IN ('ahorros','corriente')),
        CONSTRAINT "chk_suppliers_bank_number" CHECK ("bank_account_number" IS NULL OR "bank_account_number" ~ '^[0-9]{6,30}$'),
        CONSTRAINT "chk_suppliers_bank_complete" CHECK (("bank_account_number" IS NULL) = ("bank_name" IS NULL) AND ("bank_account_number" IS NULL) = ("bank_account_type" IS NULL)),
        CONSTRAINT "chk_suppliers_reason" CHECK ("status" = 'active' OR length(btrim(coalesce("status_reason", ''))) > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_suppliers_tenant_status_type" ON "suppliers" ("tenant_id", "status", "supplier_type")')
    await queryRunner.query('CREATE INDEX "idx_suppliers_tenant_name" ON "suppliers" ("tenant_id", lower("name"))')

    await queryRunner.query(`
      CREATE TABLE "supplier_status_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "supplier_id" uuid NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20) NOT NULL,
        "reason" varchar(500),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_supplier_status_history_supplier" FOREIGN KEY ("supplier_id", "tenant_id") REFERENCES "suppliers" ("id", "tenant_id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_supplier_status_history_supplier" ON "supplier_status_history" ("supplier_id", "changed_at")')

    await queryRunner.query(`
      CREATE TABLE "supplier_contacts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "supplier_id" uuid NOT NULL,
        "name" varchar(200) NOT NULL,
        "position" varchar(100),
        "email" varchar(200),
        "phone" varchar(40),
        "is_primary" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_supplier_contacts_supplier" FOREIGN KEY ("supplier_id", "tenant_id") REFERENCES "suppliers" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "chk_supplier_contacts_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_supplier_contacts_reach" CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL),
        CONSTRAINT "chk_supplier_contacts_primary_active" CHECK (NOT "is_primary" OR "is_active")
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_supplier_contacts_primary" ON "supplier_contacts" ("supplier_id") WHERE "is_primary"')
    await queryRunner.query('CREATE INDEX "idx_supplier_contacts_supplier" ON "supplier_contacts" ("supplier_id")')

    await queryRunner.query(`
      CREATE TABLE "supplier_documents" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "supplier_id" uuid NOT NULL,
        "doc_type" varchar(30) NOT NULL,
        "number" varchar(60),
        "issued_on" date,
        "expires_on" date,
        "notes" varchar(500),
        "voided_at" timestamptz,
        "voided_by" uuid,
        "void_reason" varchar(300),
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_supplier_documents_supplier" FOREIGN KEY ("supplier_id", "tenant_id") REFERENCES "suppliers" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "chk_supplier_documents_type" CHECK ("doc_type" IN ('rut','camara_comercio','invima','habilitacion','certificado_bancario','poliza','otro')),
        CONSTRAINT "chk_supplier_documents_dates" CHECK ("issued_on" IS NULL OR "expires_on" IS NULL OR "expires_on" >= "issued_on"),
        CONSTRAINT "chk_supplier_documents_void" CHECK (("voided_at" IS NULL) = ("voided_by" IS NULL) AND ("voided_at" IS NULL) = ("void_reason" IS NULL))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_supplier_documents_supplier" ON "supplier_documents" ("supplier_id")')
    await queryRunner.query(
      'CREATE INDEX "idx_supplier_documents_expiry" ON "supplier_documents" ("tenant_id", "expires_on") WHERE "voided_at" IS NULL AND "expires_on" IS NOT NULL'
    )

    await queryRunner.query(`
      CREATE TABLE "supplier_evaluations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "supplier_id" uuid NOT NULL,
        "evaluated_by" uuid NOT NULL,
        "quality" smallint NOT NULL,
        "delivery" smallint NOT NULL,
        "price" smallint NOT NULL,
        "service" smallint NOT NULL,
        "compliance" smallint NOT NULL,
        "overall" numeric(3,2) GENERATED ALWAYS AS (round(("quality" + "delivery" + "price" + "service" + "compliance")::numeric / 5, 2)) STORED,
        "comments" varchar(1000),
        "evaluated_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_supplier_evaluations_supplier" FOREIGN KEY ("supplier_id", "tenant_id") REFERENCES "suppliers" ("id", "tenant_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_supplier_evaluations_user" FOREIGN KEY ("evaluated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_supplier_evaluations_scores" CHECK ("quality" BETWEEN 1 AND 5 AND "delivery" BETWEEN 1 AND 5 AND "price" BETWEEN 1 AND 5 AND "service" BETWEEN 1 AND 5 AND "compliance" BETWEEN 1 AND 5)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_supplier_evaluations_supplier" ON "supplier_evaluations" ("supplier_id", "evaluated_at")')
    for (const table of ['supplier_status_history', 'supplier_evaluations']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION prevent_modification()`
      )
    }

    for (const table of ['suppliers', 'supplier_status_history', 'supplier_contacts', 'supplier_documents', 'supplier_evaluations']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Guardián del proveedor: identidad inmutable, transiciones y motivo ──
    await queryRunner.query(`
      CREATE FUNCTION supplier_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Un proveedor no se puede eliminar; inactívelo o bloquéelo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'active' THEN
            RAISE EXCEPTION 'Un proveedor nuevo debe crearse activo' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code"
           OR NEW."tax_id" IS DISTINCT FROM OLD."tax_id" OR NEW."tax_id_dv" IS DISTINCT FROM OLD."tax_id_dv" THEN
          RAISE EXCEPTION 'El código y el NIT del proveedor no se pueden modificar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF OLD."status" = NEW."status" OR NOT (
               (OLD."status" = 'active' AND NEW."status" IN ('inactive','blocked'))
            OR (OLD."status" = 'inactive' AND NEW."status" IN ('active','blocked'))
            OR (OLD."status" = 'blocked' AND NEW."status" IN ('active','inactive'))) THEN
            RAISE EXCEPTION 'Transición de estado no permitida: % -> %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status_reason" IS NULL OR length(btrim(NEW."status_reason")) = 0
             OR NEW."status_reason" IS NOT DISTINCT FROM OLD."status_reason" THEN
            RAISE EXCEPTION 'Todo cambio de estado exige un motivo nuevo' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status_changed_by" IS NULL THEN
            RAISE EXCEPTION 'Todo cambio de estado exige el usuario responsable' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."status_changed_at" := now();
        ELSIF NEW."status_reason" IS DISTINCT FROM OLD."status_reason" THEN
          RAISE EXCEPTION 'El motivo solo se cambia junto con el estado' USING ERRCODE = 'restrict_violation';
        END IF;
        NEW."updated_at" := now();
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_suppliers_guard" BEFORE INSERT OR UPDATE OR DELETE ON "suppliers" FOR EACH ROW EXECUTE FUNCTION supplier_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION supplier_status_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status" THEN
          INSERT INTO "supplier_status_history" ("tenant_id", "supplier_id", "from_status", "to_status", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."status" END, NEW."status",
                  CASE WHEN TG_OP = 'INSERT' THEN 'Estado inicial' ELSE NEW."status_reason" END,
                  CASE WHEN TG_OP = 'INSERT' THEN NEW."created_by" ELSE NEW."status_changed_by" END);
        END IF;
        RETURN NULL;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_suppliers_status_log" AFTER INSERT OR UPDATE ON "suppliers" FOR EACH ROW EXECUTE FUNCTION supplier_status_log()'
    )

    // ── Documentos: solo se pueden anular (una vez); el resto es inmutable. Contactos: no se borran ──
    await queryRunner.query(`
      CREATE FUNCTION supplier_documents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los documentos del proveedor no se eliminan; anúlelos con un motivo' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."voided_at" IS NOT NULL THEN
          RAISE EXCEPTION 'El documento ya está anulado y no puede cambiar' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id"
           OR NEW."doc_type" IS DISTINCT FROM OLD."doc_type" OR NEW."number" IS DISTINCT FROM OLD."number"
           OR NEW."issued_on" IS DISTINCT FROM OLD."issued_on" OR NEW."expires_on" IS DISTINCT FROM OLD."expires_on"
           OR NEW."notes" IS DISTINCT FROM OLD."notes" OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Un documento no se modifica: anúlelo y registre uno nuevo' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_supplier_documents_guard" BEFORE UPDATE OR DELETE ON "supplier_documents" FOR EACH ROW EXECUTE FUNCTION supplier_documents_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION supplier_contacts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los contactos no se eliminan; desactívelos' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" THEN
          RAISE EXCEPTION 'Un contacto no puede cambiar de proveedor' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_supplier_contacts_guard" BEFORE UPDATE OR DELETE ON "supplier_contacts" FOR EACH ROW EXECUTE FUNCTION supplier_contacts_guard()'
    )

    // ── Punto de integración con Compras: solo un proveedor activo recibe órdenes ──
    await queryRunner.query(`
      CREATE FUNCTION supplier_assert_active(p_supplier uuid) RETURNS void LANGUAGE plpgsql AS $$
      DECLARE s record;
      BEGIN
        SELECT "code", "status" INTO s FROM "suppliers" WHERE "id" = p_supplier FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'El proveedor no existe' USING ERRCODE = 'restrict_violation';
        END IF;
        IF s."status" <> 'active' THEN
          RAISE EXCEPTION 'El proveedor % está % y no puede recibir nuevas órdenes', s."code", s."status" USING ERRCODE = 'restrict_violation';
        END IF;
      END $$
    `)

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
          GRANT SELECT, INSERT, UPDATE ON "suppliers", "supplier_contacts", "supplier_documents" TO hospital_app;
          GRANT SELECT, INSERT ON "supplier_status_history", "supplier_evaluations" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "suppliers", "supplier_contacts", "supplier_documents" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "supplier_status_history", "supplier_evaluations" FROM hospital_app;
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
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'supplier'`)
    for (const table of ['supplier_evaluations', 'supplier_documents', 'supplier_contacts', 'supplier_status_history', 'suppliers']) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}" CASCADE`)
    }
    for (const fn of [
      'supplier_assert_active(uuid)',
      'supplier_contacts_guard()',
      'supplier_documents_guard()',
      'supplier_status_log()',
      'supplier_guard()',
      'supplier_nit_dv(text)'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}`)
    }
  }
}
