import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/** Tablas con tenant_id aisladas por RLS. */
const TENANT_TABLES = ['lab_tests', 'lab_analytes', 'lab_specimens', 'lab_specimen_results']

const PERMISSIONS: Array<[string, string]> = [
  ['lab:read', 'Leer catálogo, muestras, lista de trabajo e indicadores del laboratorio'],
  ['lab:write', 'Gestionar catálogo, muestras y captura de resultados de laboratorio'],
  ['lab:validate', 'Validar resultados de laboratorio (bacteriólogo)']
]

const SECTIONS = `'hematologia','quimica','microbiologia','inmunologia','uroanalisis','coprologia','hormonas','otros'`
const SPECIMEN_TYPES = `'sangre_total','suero','plasma','orina','heces','hisopado','lcr','otro'`

export class CreateLabManagement20261114121000 implements MigrationInterface {
  name = 'CreateLabManagement20261114121000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // La validación del bacteriólogo emite la versión 'final' como enmienda del resultado 'preliminary';
    // se amplía el CHECK existente para admitir enmiendas 'final' además de 'corrected'.
    await queryRunner.query('ALTER TABLE "lab_results" DROP CONSTRAINT "chk_lab_results_amendment"')
    await queryRunner.query(
      `ALTER TABLE "lab_results" ADD CONSTRAINT "chk_lab_results_amendment" CHECK ((amends_result_id IS NULL AND amendment_reason IS NULL AND status <> 'corrected') OR (amends_result_id IS NOT NULL AND amendment_reason IS NOT NULL AND status IN ('final', 'corrected')))`
    )

    // ── Catálogo de exámenes ───────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "lab_tests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(255) NOT NULL,
        "section" varchar(30) NOT NULL,
        "specimen_type" varchar(30) NOT NULL,
        "container" varchar(120),
        "volume_ml" numeric(8,2),
        "fasting_required" boolean NOT NULL DEFAULT false,
        "tat_hours" integer NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_tests" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_tests_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_lab_tests_section" CHECK ("section" IN (${SECTIONS})),
        CONSTRAINT "chk_lab_tests_specimen_type" CHECK ("specimen_type" IN (${SPECIMEN_TYPES})),
        CONSTRAINT "chk_lab_tests_tat" CHECK ("tat_hours" > 0),
        CONSTRAINT "chk_lab_tests_volume" CHECK ("volume_ml" IS NULL OR "volume_ml" >= 0)
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_lab_tests_tenant_code" ON "lab_tests" ("tenant_id", "code")')
    await queryRunner.query('CREATE INDEX "idx_lab_tests_tenant_section" ON "lab_tests" ("tenant_id", "section", "is_active")')

    // ── Analitos ───────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "lab_analytes" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(255) NOT NULL,
        "unit" varchar(40),
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_analytes" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_analytes_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_analytes_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests" ("id") ON DELETE CASCADE
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_lab_analytes_test_code" ON "lab_analytes" ("test_id", "code")')

    // ── Rangos de referencia (sin tenant_id: RLS vía analito) ──────────────
    await queryRunner.query(`
      CREATE TABLE "lab_reference_ranges" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "analyte_id" uuid NOT NULL,
        "sex" char(1),
        "age_min_years" integer,
        "age_max_years" integer,
        "min_value" numeric(14,4),
        "max_value" numeric(14,4),
        "critical_low" numeric(14,4),
        "critical_high" numeric(14,4),
        CONSTRAINT "pk_lab_reference_ranges" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_reference_ranges_analyte" FOREIGN KEY ("analyte_id") REFERENCES "lab_analytes" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_lab_reference_ranges_sex" CHECK ("sex" IS NULL OR "sex" IN ('F','M')),
        CONSTRAINT "chk_lab_reference_ranges_age" CHECK (
          ("age_min_years" IS NULL OR "age_min_years" >= 0) AND ("age_max_years" IS NULL OR "age_min_years" IS NULL OR "age_min_years" <= "age_max_years")
        ),
        CONSTRAINT "chk_lab_reference_ranges_values" CHECK ("min_value" IS NULL OR "max_value" IS NULL OR "min_value" <= "max_value"),
        CONSTRAINT "chk_lab_reference_ranges_critical" CHECK ("critical_low" IS NULL OR "critical_high" IS NULL OR "critical_low" <= "critical_high")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_lab_reference_ranges_analyte" ON "lab_reference_ranges" ("analyte_id")')

    // ── Muestras ───────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "lab_specimens" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "test_id" uuid NOT NULL,
        "accession_number" varchar(30) NOT NULL,
        "specimen_type" varchar(30) NOT NULL,
        "container" varchar(120),
        "status" varchar(20) NOT NULL DEFAULT 'pendiente_toma',
        "collected_by" uuid,
        "collected_at" timestamptz,
        "received_by" uuid,
        "received_at" timestamptz,
        "processing_started_at" timestamptz,
        "processed_at" timestamptz,
        "rejected_by" uuid,
        "rejected_at" timestamptz,
        "rejection_reason" varchar(30),
        "rejection_notes" varchar(500),
        "recollection_of_id" uuid,
        "notes" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_specimens" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_specimens_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_order" FOREIGN KEY ("order_id") REFERENCES "clinical_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_test" FOREIGN KEY ("test_id") REFERENCES "lab_tests" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_collected_by" FOREIGN KEY ("collected_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_received_by" FOREIGN KEY ("received_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_rejected_by" FOREIGN KEY ("rejected_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimens_recollection" FOREIGN KEY ("recollection_of_id") REFERENCES "lab_specimens" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_lab_specimens_status" CHECK ("status" IN ('pendiente_toma','tomada','recibida','en_proceso','procesada','rechazada')),
        CONSTRAINT "chk_lab_specimens_type" CHECK ("specimen_type" IN (${SPECIMEN_TYPES})),
        CONSTRAINT "chk_lab_specimens_rejection_reason" CHECK (
          "rejection_reason" IS NULL OR "rejection_reason" IN ('hemolizada','insuficiente','mal_rotulada','coagulada','fuera_de_tiempo','otro')
        ),
        CONSTRAINT "chk_lab_specimens_rejected" CHECK (
          ("status" = 'rechazada') = ("rejection_reason" IS NOT NULL AND "rejected_at" IS NOT NULL AND "rejected_by" IS NOT NULL)
        ),
        CONSTRAINT "chk_lab_specimens_collected" CHECK (
          "status" IN ('pendiente_toma','rechazada') OR ("collected_at" IS NOT NULL AND "collected_by" IS NOT NULL)
        ),
        CONSTRAINT "chk_lab_specimens_received" CHECK (
          "status" NOT IN ('recibida','en_proceso','procesada') OR ("received_at" IS NOT NULL AND "received_by" IS NOT NULL)
        ),
        CONSTRAINT "chk_lab_specimens_processed" CHECK ("status" <> 'procesada' OR "processed_at" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_lab_specimens_tenant_accession" ON "lab_specimens" ("tenant_id", "accession_number")')
    await queryRunner.query('CREATE INDEX "idx_lab_specimens_facility_status" ON "lab_specimens" ("tenant_id", "facility_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_lab_specimens_order" ON "lab_specimens" ("order_id")')
    await queryRunner.query('CREATE INDEX "idx_lab_specimens_created" ON "lab_specimens" ("tenant_id", "facility_id", "created_at")')

    // ── Puente resultado ↔ muestra/analito (lab_results no se altera) ──────
    await queryRunner.query(`
      CREATE TABLE "lab_specimen_results" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "specimen_id" uuid NOT NULL,
        "lab_result_id" uuid NOT NULL,
        "analyte_id" uuid NOT NULL,
        "stage" varchar(20) NOT NULL,
        "is_critical" boolean NOT NULL DEFAULT false,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_lab_specimen_results" PRIMARY KEY ("id"),
        CONSTRAINT "fk_lab_specimen_results_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimen_results_specimen" FOREIGN KEY ("specimen_id") REFERENCES "lab_specimens" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimen_results_result" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimen_results_analyte" FOREIGN KEY ("analyte_id") REFERENCES "lab_analytes" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_lab_specimen_results_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_lab_specimen_results_stage" CHECK ("stage" IN ('preliminary','final'))
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_lab_specimen_results_result" ON "lab_specimen_results" ("lab_result_id")')
    await queryRunner.query('CREATE INDEX "idx_lab_specimen_results_specimen" ON "lab_specimen_results" ("specimen_id", "stage")')
    // Un solo preliminar por analito y muestra
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_lab_specimen_results_preliminary" ON "lab_specimen_results" ("specimen_id", "analyte_id") WHERE "stage" = 'preliminary'`
    )

    // ── RLS por tenant ─────────────────────────────────────────────────────
    for (const table of TENANT_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }
    await queryRunner.query('ALTER TABLE "lab_reference_ranges" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "lab_reference_ranges_tenant_isolation" ON "lab_reference_ranges"
      USING (EXISTS (SELECT 1 FROM "lab_analytes" a WHERE a."id" = "lab_reference_ranges"."analyte_id" AND (a."tenant_id" = ${TENANT} OR ${PLATFORM})))
      WITH CHECK (EXISTS (SELECT 1 FROM "lab_analytes" a WHERE a."id" = "lab_reference_ranges"."analyte_id" AND (a."tenant_id" = ${TENANT} OR ${PLATFORM})))
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "lab_tests" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "lab_analytes" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "lab_reference_ranges" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "lab_specimens" TO hospital_app;
          GRANT SELECT, INSERT ON "lab_specimen_results" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las validaciones 'final' que enmiendan un preliminar no cumplen el CHECK original: se reetiquetan como 'corrected'.
    await queryRunner.query('ALTER TABLE "lab_results" DISABLE TRIGGER "trg_lab_results_immutable"')
    await queryRunner.query(`UPDATE "lab_results" SET "status" = 'corrected' WHERE "amends_result_id" IS NOT NULL AND "status" = 'final'`)
    await queryRunner.query('ALTER TABLE "lab_results" ENABLE TRIGGER "trg_lab_results_immutable"')
    await queryRunner.query('ALTER TABLE "lab_results" DROP CONSTRAINT "chk_lab_results_amendment"')
    await queryRunner.query(
      `ALTER TABLE "lab_results" ADD CONSTRAINT "chk_lab_results_amendment" CHECK ((amends_result_id IS NULL AND amendment_reason IS NULL AND status <> 'corrected') OR (amends_result_id IS NOT NULL AND amendment_reason IS NOT NULL AND status = 'corrected'))`
    )

    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'lab_specimen'`)
    for (const table of ['lab_specimen_results', 'lab_specimens', 'lab_reference_ranges', 'lab_analytes', 'lab_tests']) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
  }
}
