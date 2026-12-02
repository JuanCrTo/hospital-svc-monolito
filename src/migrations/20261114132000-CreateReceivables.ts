import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['collection_actions', 'payment_agreements', 'payment_agreement_invoices', 'payment_agreement_installments']

const PERMISSIONS: Array<[string, string]> = [
  ['receivable:read', 'Consultar cartera, gestiones de cobro y acuerdos de pago'],
  ['receivable:write', 'Registrar gestiones de cobro y administrar acuerdos de pago']
]

/** Cartera: gestiones de cobro y acuerdos de pago. */
export class CreateReceivables20261114132000 implements MigrationInterface {
  name = 'CreateReceivables20261114132000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Acuerdos de pago ───────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "payment_agreements" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "debtor_type" varchar(10) NOT NULL,
        "payer_id" uuid,
        "patient_id" uuid,
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "total_amount" numeric(14,2) NOT NULL,
        "installments_count" smallint NOT NULL,
        "frequency" varchar(10) NOT NULL,
        "first_due_date" date NOT NULL,
        "notes" varchar(1000),
        "defaulted_at" timestamptz,
        "fulfilled_at" timestamptz,
        "cancelled_at" timestamptz,
        "cancelled_by" uuid,
        "cancel_reason" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_payment_agreements_tenant_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_payment_agreements_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreements_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreements_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreements_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreements_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payment_agreements_debtor" CHECK (
          ("debtor_type" = 'payer' AND "payer_id" IS NOT NULL AND "patient_id" IS NULL)
          OR ("debtor_type" = 'patient' AND "patient_id" IS NOT NULL AND "payer_id" IS NULL)
        ),
        CONSTRAINT "chk_payment_agreements_status" CHECK ("status" IN ('active','fulfilled','defaulted','cancelled')),
        CONSTRAINT "chk_payment_agreements_frequency" CHECK ("frequency" IN ('weekly','biweekly','monthly')),
        CONSTRAINT "chk_payment_agreements_amount" CHECK ("total_amount" > 0),
        CONSTRAINT "chk_payment_agreements_installments" CHECK ("installments_count" BETWEEN 1 AND 60),
        CONSTRAINT "chk_payment_agreements_cancel" CHECK ("status" <> 'cancelled' OR ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payment_agreements_status" ON "payment_agreements" ("tenant_id", "status")')
    await queryRunner.query(
      'CREATE INDEX "idx_payment_agreements_payer" ON "payment_agreements" ("tenant_id", "payer_id") WHERE "payer_id" IS NOT NULL'
    )
    await queryRunner.query(
      'CREATE INDEX "idx_payment_agreements_patient" ON "payment_agreements" ("tenant_id", "patient_id") WHERE "patient_id" IS NOT NULL'
    )

    await queryRunner.query(`
      CREATE TABLE "payment_agreement_invoices" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "agreement_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "balance_at_agreement" numeric(14,2) NOT NULL,
        CONSTRAINT "uq_payment_agreement_invoices" UNIQUE ("agreement_id", "invoice_id"),
        CONSTRAINT "fk_payment_agreement_invoices_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreement_invoices_agreement" FOREIGN KEY ("agreement_id") REFERENCES "payment_agreements" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_payment_agreement_invoices_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payment_agreement_invoices_balance" CHECK ("balance_at_agreement" > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payment_agreement_invoices_invoice" ON "payment_agreement_invoices" ("tenant_id", "invoice_id")')

    await queryRunner.query(`
      CREATE TABLE "payment_agreement_installments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "agreement_id" uuid NOT NULL,
        "number" smallint NOT NULL,
        "due_date" date NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'pending',
        "payment_id" uuid,
        "paid_at" timestamptz,
        "paid_marked_by" uuid,
        CONSTRAINT "uq_payment_agreement_installments_number" UNIQUE ("agreement_id", "number"),
        CONSTRAINT "fk_payment_agreement_installments_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreement_installments_agreement" FOREIGN KEY ("agreement_id") REFERENCES "payment_agreements" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_payment_agreement_installments_payment" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payment_agreement_installments_marked_by" FOREIGN KEY ("paid_marked_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payment_agreement_installments_status" CHECK ("status" IN ('pending','paid')),
        CONSTRAINT "chk_payment_agreement_installments_amount" CHECK ("amount" > 0),
        CONSTRAINT "chk_payment_agreement_installments_number" CHECK ("number" >= 1),
        CONSTRAINT "chk_payment_agreement_installments_paid" CHECK ("status" <> 'paid' OR ("payment_id" IS NOT NULL AND "paid_at" IS NOT NULL))
      )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_payment_agreement_installments_due" ON "payment_agreement_installments" ("tenant_id", "status", "due_date")'
    )
    // Un pago solo puede aplicarse a una cuota
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_payment_agreement_installments_payment" ON "payment_agreement_installments" ("payment_id") WHERE "payment_id" IS NOT NULL'
    )

    // ── Gestiones de cobro (append-only) ───────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "collection_actions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "debtor_type" varchar(10) NOT NULL,
        "payer_id" uuid,
        "patient_id" uuid,
        "invoice_id" uuid,
        "agreement_id" uuid,
        "type" varchar(30) NOT NULL,
        "result" varchar(30) NOT NULL,
        "notes" varchar(2000) NOT NULL,
        "contact_name" varchar(200),
        "performed_at" timestamptz NOT NULL,
        "next_contact_date" date,
        "responsible_user_id" uuid NOT NULL,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_collection_actions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_agreement" FOREIGN KEY ("agreement_id") REFERENCES "payment_agreements" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_responsible" FOREIGN KEY ("responsible_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_collection_actions_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_collection_actions_debtor" CHECK (
          ("debtor_type" = 'payer' AND "payer_id" IS NOT NULL AND "patient_id" IS NULL)
          OR ("debtor_type" = 'patient' AND "patient_id" IS NOT NULL AND "payer_id" IS NULL)
        ),
        CONSTRAINT "chk_collection_actions_type" CHECK ("type" IN ('call','email','letter','persuasive_collection','visit','legal_collection','other')),
        CONSTRAINT "chk_collection_actions_result" CHECK (
          "result" IN ('contacted','no_answer','payment_promise','agreement_proposed','dispute','wrong_contact','refused','other')
        )
      )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_collection_actions_debtor" ON "collection_actions" ("tenant_id", "debtor_type", "payer_id", "patient_id", "performed_at")'
    )
    await queryRunner.query(
      'CREATE INDEX "idx_collection_actions_next_contact" ON "collection_actions" ("tenant_id", "next_contact_date") WHERE "next_contact_date" IS NOT NULL'
    )
    await queryRunner.query('CREATE INDEX "idx_collection_actions_invoice" ON "collection_actions" ("invoice_id") WHERE "invoice_id" IS NOT NULL')
    await queryRunner.query(
      'CREATE TRIGGER "trg_collection_actions_immutable" BEFORE UPDATE OR DELETE ON "collection_actions" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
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

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "collection_actions" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "payment_agreements" TO hospital_app;
          GRANT SELECT, INSERT ON "payment_agreement_invoices" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "payment_agreement_installments" TO hospital_app;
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

    for (const table of [...TENANT_TABLES].reverse()) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
    }
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_collection_actions_immutable" ON "collection_actions"')
    await queryRunner.query('DROP TABLE IF EXISTS "collection_actions"')
    await queryRunner.query('DROP TABLE IF EXISTS "payment_agreement_installments"')
    await queryRunner.query('DROP TABLE IF EXISTS "payment_agreement_invoices"')
    await queryRunner.query('DROP TABLE IF EXISTS "payment_agreements"')
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'payment_agreement'`)
  }
}
