import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/** Tablas de auditoría de cuentas médicas (orden de creación). */
const TABLES = ['claim_filings', 'claim_filing_invoices', 'claim_glosas', 'claim_glosa_events']

const PERMISSIONS: Array<[string, string]> = [
  ['claims:read', 'Leer radicaciones, glosas e indicadores de auditoría de cuentas'],
  ['claims:write', 'Radicar cuentas y registrar glosas, decisiones y conciliaciones'],
  ['claims:respond', 'Responder glosas como prestador']
]

const FILING_STATUSES = `'preparada','radicada','en_auditoria','glosada','aprobada','cerrada','devuelta'`
const GLOSA_STATUSES = `'abierta','respondida','aceptada_total','aceptada_parcial','levantada','ratificada','conciliada','cerrada'`

export class CreateClaimsAudit20261114133000 implements MigrationInterface {
  name = 'CreateClaimsAudit20261114133000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Radicaciones (cuentas de cobro) ────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "claim_filings" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "payer_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'preparada',
        "total_amount" numeric(14,2) NOT NULL DEFAULT 0,
        "filing_date" date,
        "payer_filing_number" varchar(60),
        "glosa_deadline" date,
        "notes" varchar(1000),
        "return_reason" varchar(1000),
        "audit_started_at" timestamptz,
        "returned_at" timestamptz,
        "approved_at" timestamptz,
        "closed_at" timestamptz,
        "filed_by" uuid,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_claim_filings_tenant_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_claim_filings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_filings_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_filings_filed_by" FOREIGN KEY ("filed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_filings_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_claim_filings_status" CHECK ("status" IN (${FILING_STATUSES})),
        CONSTRAINT "chk_claim_filings_total" CHECK ("total_amount" >= 0),
        CONSTRAINT "chk_claim_filings_filed" CHECK (
          "status" IN ('preparada') OR ("filing_date" IS NOT NULL AND "payer_filing_number" IS NOT NULL AND "glosa_deadline" IS NOT NULL)
        ),
        CONSTRAINT "chk_claim_filings_returned" CHECK ("status" <> 'devuelta' OR "return_reason" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_claim_filings_payer" ON "claim_filings" ("tenant_id", "payer_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_claim_filings_filing_date" ON "claim_filings" ("tenant_id", "filing_date")')

    // ── Facturas de la radicación ──────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "claim_filing_invoices" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "filing_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "invoice_number" varchar(30),
        "amount" numeric(14,2) NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_claim_filing_invoices_filing_invoice" UNIQUE ("filing_id", "invoice_id"),
        CONSTRAINT "fk_claim_filing_invoices_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_filing_invoices_filing" FOREIGN KEY ("filing_id") REFERENCES "claim_filings" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_claim_filing_invoices_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_claim_filing_invoices_amount" CHECK ("amount" >= 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_claim_filing_invoices_filing" ON "claim_filing_invoices" ("filing_id")')
    // Una factura solo puede estar en una radicación activa
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_claim_filing_invoices_active_invoice" ON "claim_filing_invoices" ("tenant_id", "invoice_id") WHERE "active"'
    )

    // ── Glosas ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "claim_glosas" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "filing_id" uuid NOT NULL,
        "filing_invoice_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "invoice_line_id" uuid,
        "concept_code" smallint NOT NULL,
        "specific_code" varchar(3) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "payer_observation" varchar(2000) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'abierta',
        "notified_at" date NOT NULL,
        "response_deadline" date NOT NULL,
        "extemporaneous" boolean NOT NULL DEFAULT false,
        "response_code" varchar(3),
        "accepted_amount" numeric(14,2),
        "rejected_amount" numeric(14,2),
        "response_justification" varchar(4000),
        "response_supports" varchar(2000),
        "responded_at" timestamptz,
        "responded_by" uuid,
        "decision_notes" varchar(2000),
        "decided_at" timestamptz,
        "decided_by" uuid,
        "conciliation_recognized_amount" numeric(14,2),
        "conciliation_accepted_amount" numeric(14,2),
        "conciliation_minutes" text,
        "conciliated_at" timestamptz,
        "conciliated_by" uuid,
        "closed_at" timestamptz,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_claim_glosas_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_filing" FOREIGN KEY ("filing_id") REFERENCES "claim_filings" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_filing_invoice" FOREIGN KEY ("filing_invoice_id") REFERENCES "claim_filing_invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_invoice_line" FOREIGN KEY ("invoice_line_id") REFERENCES "invoice_lines" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_responded_by" FOREIGN KEY ("responded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_decided_by" FOREIGN KEY ("decided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_conciliated_by" FOREIGN KEY ("conciliated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosas_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_claim_glosas_status" CHECK ("status" IN (${GLOSA_STATUSES})),
        CONSTRAINT "chk_claim_glosas_concept" CHECK ("concept_code" IN (1,2,3,4,5,6,8,9)),
        CONSTRAINT "chk_claim_glosas_specific_code" CHECK ("specific_code" ~ '^[1-9][0-9]{2}$' AND left("specific_code", 1)::smallint = "concept_code"),
        CONSTRAINT "chk_claim_glosas_amount" CHECK ("amount" > 0),
        CONSTRAINT "chk_claim_glosas_deadline" CHECK ("response_deadline" >= "notified_at"),
        CONSTRAINT "chk_claim_glosas_response_code" CHECK ("response_code" IS NULL OR "response_code" IN ('996','997','998')),
        CONSTRAINT "chk_claim_glosas_response" CHECK (
          ("response_code" IS NULL AND "accepted_amount" IS NULL AND "rejected_amount" IS NULL)
          OR ("response_code" IS NOT NULL AND "accepted_amount" >= 0 AND "rejected_amount" >= 0 AND "accepted_amount" + "rejected_amount" = "amount")
        ),
        CONSTRAINT "chk_claim_glosas_responded" CHECK ("status" = 'abierta' OR "response_code" IS NOT NULL),
        CONSTRAINT "chk_claim_glosas_conciliation" CHECK (
          ("conciliation_recognized_amount" IS NULL AND "conciliation_accepted_amount" IS NULL)
          OR ("conciliation_recognized_amount" >= 0 AND "conciliation_accepted_amount" >= 0
              AND "conciliation_recognized_amount" + "conciliation_accepted_amount" = "amount" AND "conciliation_minutes" IS NOT NULL)
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_claim_glosas_filing" ON "claim_glosas" ("tenant_id", "filing_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_claim_glosas_invoice" ON "claim_glosas" ("tenant_id", "invoice_id")')
    await queryRunner.query(
      `CREATE INDEX "idx_claim_glosas_open_deadline" ON "claim_glosas" ("tenant_id", "response_deadline") WHERE "status" = 'abierta'`
    )

    // ── Eventos de glosa (solo inserción) ──────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "claim_glosa_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "glosa_id" uuid NOT NULL,
        "event_type" varchar(20) NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20) NOT NULL,
        "amount" numeric(14,2),
        "notes" varchar(4000),
        "data" jsonb,
        "actor_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_claim_glosa_events_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosa_events_glosa" FOREIGN KEY ("glosa_id") REFERENCES "claim_glosas" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_claim_glosa_events_actor" FOREIGN KEY ("actor_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_claim_glosa_events_type" CHECK ("event_type" IN ('created','responded','resolved','conciliated','closed')),
        CONSTRAINT "chk_claim_glosa_events_to_status" CHECK ("to_status" IN (${GLOSA_STATUSES})),
        CONSTRAINT "chk_claim_glosa_events_from_status" CHECK ("from_status" IS NULL OR "from_status" IN (${GLOSA_STATUSES}))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_claim_glosa_events_glosa" ON "claim_glosa_events" ("glosa_id", "created_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_claim_glosa_events_immutable" BEFORE UPDATE OR DELETE ON "claim_glosa_events" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    // ── RLS por tenant ─────────────────────────────────────────────────────
    for (const table of TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "claim_filings" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON "claim_filing_invoices" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "claim_glosas" TO hospital_app;
          GRANT SELECT, INSERT ON "claim_glosa_events" TO hospital_app;
        END IF;
      END $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_claim_glosa_events_immutable" ON "claim_glosa_events"')
    for (const table of [...TABLES].reverse()) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'claim_filing'`)
  }
}
