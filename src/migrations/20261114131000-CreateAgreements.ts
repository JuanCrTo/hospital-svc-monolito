import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['agreements', 'agreement_tariffs']

const PERMISSIONS: Array<[string, string]> = [
  ['agreement:read', 'Leer convenios, tarifas pactadas y cotizar'],
  ['agreement:write', 'Crear, modificar y cambiar estado de convenios y tarifas']
]

/** Convenios con pagadores (EPS/aseguradoras), sedes y tarifas pactadas. Depende de `payers` (20261114130000). */
export class CreateAgreements20261114131000 implements MigrationInterface {
  name = 'CreateAgreements20261114131000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Convenios ──────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "agreements" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(200) NOT NULL,
        "payer_id" uuid NOT NULL,
        "modality" varchar(20) NOT NULL,
        "regime" varchar(20) NOT NULL,
        "valid_from" date NOT NULL,
        "valid_to" date NOT NULL,
        "base_manual" varchar(20) NOT NULL,
        "manual_adjustment_percent" numeric(7,2) NOT NULL DEFAULT 0,
        "ceiling_value" numeric(16,2),
        "assigned_population" integer,
        "capitation_value" numeric(14,2),
        "payment_term_days" integer NOT NULL DEFAULT 30,
        "requires_prior_authorization" boolean NOT NULL DEFAULT false,
        "status" varchar(20) NOT NULL DEFAULT 'borrador',
        "support_document" varchar(500),
        "notes" varchar(4000),
        "status_reason" varchar(500),
        "status_changed_at" timestamptz,
        "created_by" uuid NOT NULL,
        "updated_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_agreements_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_agreements_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_agreements_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_agreements_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_agreements_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_agreements_modality" CHECK ("modality" IN ('evento','capitacion','pgp','paquete','otro')),
        CONSTRAINT "chk_agreements_regime" CHECK ("regime" IN ('contributivo','subsidiado','otro')),
        CONSTRAINT "chk_agreements_manual" CHECK ("base_manual" IN ('soat','iss_2001','iss_2004','propio')),
        CONSTRAINT "chk_agreements_status" CHECK ("status" IN ('borrador','vigente','suspendido','terminado')),
        CONSTRAINT "chk_agreements_validity" CHECK ("valid_to" >= "valid_from"),
        CONSTRAINT "chk_agreements_adjustment" CHECK ("manual_adjustment_percent" BETWEEN -100 AND 1000),
        CONSTRAINT "chk_agreements_ceiling" CHECK ("ceiling_value" IS NULL OR "ceiling_value" >= 0),
        CONSTRAINT "chk_agreements_population" CHECK ("assigned_population" IS NULL OR "assigned_population" >= 0),
        CONSTRAINT "chk_agreements_capitation" CHECK ("capitation_value" IS NULL OR "capitation_value" >= 0),
        CONSTRAINT "chk_agreements_payment_term" CHECK ("payment_term_days" BETWEEN 0 AND 365)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_agreements_payer" ON "agreements" ("tenant_id", "payer_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_agreements_validity" ON "agreements" ("tenant_id", "status", "valid_to")')
    // El no-solapamiento de vigentes (pagador+modalidad) se valida en servicio con advisory lock:
    // una exclusión GiST exigiría la extensión btree_gist, que no se asume instalada.
    await queryRunner.query(
      `CREATE INDEX "idx_agreements_active_lookup" ON "agreements" ("tenant_id", "payer_id", "modality", "valid_from", "valid_to") WHERE "status" = 'vigente'`
    )

    // ── Sedes del convenio (vacío = todas) ─────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "agreement_facilities" (
        "agreement_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        CONSTRAINT "pk_agreement_facilities" PRIMARY KEY ("agreement_id", "facility_id"),
        CONSTRAINT "fk_agreement_facilities_agreement" FOREIGN KEY ("agreement_id") REFERENCES "agreements" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_agreement_facilities_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_agreement_facilities_facility" ON "agreement_facilities" ("facility_id")')

    // ── Tarifas pactadas ───────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "agreement_tariffs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "agreement_id" uuid NOT NULL,
        "service_code" varchar(40) NOT NULL,
        "code_system" varchar(10) NOT NULL,
        "description" varchar(300) NOT NULL,
        "service_type" varchar(20) NOT NULL,
        "agreed_value" numeric(14,2),
        "manual_percent" numeric(7,2),
        "requires_authorization" boolean NOT NULL DEFAULT false,
        "max_quantity" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_agreement_tariffs_service" UNIQUE ("agreement_id", "service_code"),
        CONSTRAINT "fk_agreement_tariffs_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_agreement_tariffs_agreement" FOREIGN KEY ("agreement_id") REFERENCES "agreements" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_agreement_tariffs_code_system" CHECK ("code_system" IN ('cups','cum','interno')),
        CONSTRAINT "chk_agreement_tariffs_service_type" CHECK ("service_type" IN ('procedimiento','consulta','medicamento','insumo','estancia','paquete')),
        CONSTRAINT "chk_agreement_tariffs_price" CHECK (("agreed_value" IS NULL) <> ("manual_percent" IS NULL)),
        CONSTRAINT "chk_agreement_tariffs_value" CHECK ("agreed_value" IS NULL OR "agreed_value" >= 0),
        CONSTRAINT "chk_agreement_tariffs_percent" CHECK ("manual_percent" IS NULL OR "manual_percent" BETWEEN 0 AND 1000),
        CONSTRAINT "chk_agreement_tariffs_max_qty" CHECK ("max_quantity" IS NULL OR "max_quantity" > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_agreement_tariffs_code" ON "agreement_tariffs" ("tenant_id", "service_code")')

    // ── RLS ────────────────────────────────────────────────────────────────
    for (const table of TENANT_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }
    await queryRunner.query('ALTER TABLE "agreement_facilities" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "agreement_facilities_tenant_isolation" ON "agreement_facilities"
      USING (EXISTS (SELECT 1 FROM "agreements" a WHERE a."id" = "agreement_facilities"."agreement_id" AND (a."tenant_id" = ${TENANT} OR ${PLATFORM})))
      WITH CHECK (EXISTS (SELECT 1 FROM "agreements" a WHERE a."id" = "agreement_facilities"."agreement_id" AND (a."tenant_id" = ${TENANT} OR ${PLATFORM})))
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "agreements" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "agreement_facilities" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON "agreement_tariffs" TO hospital_app;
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

    for (const table of ['agreement_tariffs', 'agreement_facilities', 'agreements']) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
  }
}
