import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Facturación a asegurados (Fase 3 · 8.5–8.7).
 * - Cobertura con régimen, tipo de afiliado y nivel: base para copagos y cuotas moderadoras.
 * - Reglas de copago/cuota moderadora configurables por hospital (los valores cambian cada año).
 * - Factura con destinatario: paciente o pagador (EPS) y su convenio; las dos facturas de una atención comparten grupo.
 * - Líneas con precio pactado, parte del paciente, autorización y motivo si se desvían del convenio.
 * - Autorizaciones con cantidad consumida (nunca más de lo aprobado) y estado `consumed`.
 */
export class InsuredBilling20261116100000 implements MigrationInterface {
  name = 'InsuredBilling20261116100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Cobertura ─────────────────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "insurance_coverages"
        ADD COLUMN "regime" varchar(20),
        ADD COLUMN "affiliate_type" varchar(20),
        ADD COLUMN "income_level" varchar(5),
        ADD CONSTRAINT "chk_insurance_coverages_regime" CHECK ("regime" IS NULL OR "regime" IN ('contributivo', 'subsidiado', 'especial', 'voluntario')),
        ADD CONSTRAINT "chk_insurance_coverages_affiliate" CHECK ("affiliate_type" IS NULL OR "affiliate_type" IN ('cotizante', 'beneficiario', 'adicional')),
        ADD CONSTRAINT "chk_insurance_coverages_level" CHECK ("income_level" IS NULL OR "income_level" IN ('A', 'B', 'C', '1', '2', '3'))
    `)

    // ── Reglas de copago / cuota moderadora ─────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "copay_rules" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "regime" varchar(20) NOT NULL,
        "affiliate_type" varchar(20),
        "income_level" varchar(5),
        "service_type" varchar(30),
        "kind" varchar(20) NOT NULL,
        "fixed_amount" numeric(14,2),
        "percent" numeric(5,2),
        "max_per_event" numeric(14,2),
        "priority" integer NOT NULL DEFAULT 100,
        "valid_from" date NOT NULL,
        "valid_to" date,
        "active" boolean NOT NULL DEFAULT true,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_copay_rules_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_copay_rules_kind" CHECK (
          ("kind" = 'cuota_moderadora' AND "fixed_amount" IS NOT NULL AND "fixed_amount" >= 0 AND "percent" IS NULL)
          OR ("kind" = 'copago' AND "percent" IS NOT NULL AND "percent" BETWEEN 0 AND 100 AND "fixed_amount" IS NULL)
          OR ("kind" = 'exento' AND "fixed_amount" IS NULL AND "percent" IS NULL)
        ),
        CONSTRAINT "chk_copay_rules_regime" CHECK ("regime" IN ('contributivo', 'subsidiado', 'especial', 'voluntario')),
        CONSTRAINT "chk_copay_rules_validity" CHECK ("valid_to" IS NULL OR "valid_to" >= "valid_from"),
        CONSTRAINT "chk_copay_rules_cap" CHECK ("max_per_event" IS NULL OR "max_per_event" >= 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_copay_rules_lookup" ON "copay_rules" ("tenant_id", "regime", "active")')
    await queryRunner.query('ALTER TABLE "copay_rules" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "copay_rules_tenant_isolation" ON "copay_rules"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)

    // ── Factura: destinatario, pagador y convenio ──────────────────────
    await queryRunner.query(`
      ALTER TABLE "invoices"
        ADD COLUMN "bill_to" varchar(10) NOT NULL DEFAULT 'patient',
        ADD COLUMN "payer_id" uuid,
        ADD COLUMN "agreement_id" uuid,
        ADD COLUMN "account_group_id" uuid,
        ADD CONSTRAINT "fk_invoices_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_invoices_agreement" FOREIGN KEY ("agreement_id") REFERENCES "agreements" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "chk_invoices_bill_to" CHECK ("bill_to" IN ('patient', 'payer')),
        ADD CONSTRAINT "chk_invoices_payer_required" CHECK ("bill_to" <> 'payer' OR ("payer_id" IS NOT NULL AND "agreement_id" IS NOT NULL))
    `)
    await queryRunner.query('CREATE INDEX "idx_invoices_account_group" ON "invoices" ("account_group_id") WHERE "account_group_id" IS NOT NULL')

    // ── Línea: precio pactado, parte del paciente, autorización, desviación ──
    await queryRunner.query(`
      ALTER TABLE "invoice_lines"
        ADD COLUMN "agreed_price" numeric(14,2),
        ADD COLUMN "patient_share" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN "authorization_id" uuid,
        ADD COLUMN "price_override_reason" varchar(500),
        ADD CONSTRAINT "fk_invoice_lines_authorization" FOREIGN KEY ("authorization_id") REFERENCES "service_authorizations" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "chk_invoice_lines_patient_share" CHECK ("patient_share" >= 0),
        ADD CONSTRAINT "chk_invoice_lines_override" CHECK (
          "agreed_price" IS NULL OR "unit_price" = "agreed_price" OR length(trim(coalesce("price_override_reason", ''))) >= 15
        )
    `)

    // ── Autorizaciones: consumo ─────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "service_authorizations"
        ADD COLUMN "consumed_quantity" integer NOT NULL DEFAULT 0,
        DROP CONSTRAINT "chk_service_authorizations_status",
        ADD CONSTRAINT "chk_service_authorizations_status" CHECK ("status" IN ('requested','in_review','approved','consumed','rejected','cancelled')),
        ADD CONSTRAINT "chk_service_authorizations_consumed" CHECK (
          "consumed_quantity" >= 0 AND ("consumed_quantity" = 0 OR "consumed_quantity" <= "approved_quantity")
        )
    `)
    // Reemplaza la regla de "aprobada" para que `consumed` también exija código y vigencia.
    await queryRunner.query(`
      ALTER TABLE "service_authorizations"
        DROP CONSTRAINT "chk_service_authorizations_approved",
        ADD CONSTRAINT "chk_service_authorizations_approved" CHECK ("status" NOT IN ('approved', 'consumed') OR ("authorization_code" IS NOT NULL AND "valid_to" IS NOT NULL))
    `)

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "copay_rules" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "copay_rules" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "service_authorizations"
        DROP CONSTRAINT "chk_service_authorizations_approved",
        ADD CONSTRAINT "chk_service_authorizations_approved" CHECK ("status" <> 'approved' OR ("authorization_code" IS NOT NULL AND "valid_to" IS NOT NULL)),
        DROP CONSTRAINT "chk_service_authorizations_consumed",
        DROP CONSTRAINT "chk_service_authorizations_status",
        ADD CONSTRAINT "chk_service_authorizations_status" CHECK ("status" IN ('requested','in_review','approved','rejected','cancelled')),
        DROP COLUMN "consumed_quantity"
    `)
    await queryRunner.query(`
      ALTER TABLE "invoice_lines"
        DROP CONSTRAINT "chk_invoice_lines_override", DROP CONSTRAINT "chk_invoice_lines_patient_share",
        DROP CONSTRAINT "fk_invoice_lines_authorization",
        DROP COLUMN "price_override_reason", DROP COLUMN "authorization_id", DROP COLUMN "patient_share", DROP COLUMN "agreed_price"
    `)
    await queryRunner.query('DROP INDEX IF EXISTS "idx_invoices_account_group"')
    await queryRunner.query(`
      ALTER TABLE "invoices"
        DROP CONSTRAINT "chk_invoices_payer_required", DROP CONSTRAINT "chk_invoices_bill_to",
        DROP CONSTRAINT "fk_invoices_agreement", DROP CONSTRAINT "fk_invoices_payer",
        DROP COLUMN "account_group_id", DROP COLUMN "agreement_id", DROP COLUMN "payer_id", DROP COLUMN "bill_to"
    `)
    await queryRunner.query('DROP TABLE IF EXISTS "copay_rules"')
    await queryRunner.query(`
      ALTER TABLE "insurance_coverages"
        DROP CONSTRAINT "chk_insurance_coverages_level", DROP CONSTRAINT "chk_insurance_coverages_affiliate", DROP CONSTRAINT "chk_insurance_coverages_regime",
        DROP COLUMN "income_level", DROP COLUMN "affiliate_type", DROP COLUMN "regime"
    `)
  }
}
