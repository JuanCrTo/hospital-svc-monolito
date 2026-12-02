import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Notas crédito (Fase 3 · 8.3). Una factura emitida ya no se anula: se ajusta con notas crédito numeradas,
 * inmutables y trazables (como exige la facturación electrónica). La anulación queda solo para borradores.
 * - invoices.credited_total acumula lo acreditado; saldo = total − pagado − acreditado.
 * - Estado `credited`: factura totalmente acreditada sin pagos (terminal). Con pagos, al quedar en 0 pasa a `paid`.
 */
export class CreditNotes20261115151000 implements MigrationInterface {
  name = 'CreditNotes20261115151000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "invoices"
        ADD COLUMN "credited_total" numeric(14,2) NOT NULL DEFAULT 0,
        ADD CONSTRAINT "chk_invoices_credited" CHECK ("credited_total" >= 0 AND "amount_paid" + "credited_total" <= "total"),
        DROP CONSTRAINT "chk_invoices_status",
        ADD CONSTRAINT "chk_invoices_status" CHECK ("status" IN ('draft','issued','partially_paid','paid','credited','void'))
    `)

    await queryRunner.query(`
      CREATE TABLE "credit_notes" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "reason" varchar(500) NOT NULL,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_credit_notes_tenant_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_credit_notes_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_credit_notes_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_credit_notes_user" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_credit_notes_amount" CHECK ("amount" > 0),
        CONSTRAINT "chk_credit_notes_reason" CHECK (length(trim("reason")) >= 10)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_credit_notes_invoice" ON "credit_notes" ("invoice_id", "created_at")')
    await queryRunner.query('ALTER TABLE "credit_notes" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "credit_notes_tenant_isolation" ON "credit_notes"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_credit_notes_immutable" BEFORE UPDATE OR DELETE ON "credit_notes" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )
    await queryRunner.query(
      'CREATE TRIGGER "trg_credit_notes_no_truncate" BEFORE TRUNCATE ON "credit_notes" FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification()'
    )

    // Reglas de la factura con notas crédito (sustituye a invoice_guard).
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        mutable_after_issue text[] := ARRAY['status', 'amount_paid', 'credited_total', 'balance', 'paid_at', 'updated_at'];
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Invoices cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" IN ('void', 'credited') THEN
          RAISE EXCEPTION 'Invoice % is % and can no longer change', OLD."id", OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'draft' AND NEW."status" IN ('issued', 'void'))
          OR (OLD."status" = 'issued' AND NEW."status" IN ('partially_paid', 'paid', 'credited'))
          OR (OLD."status" = 'partially_paid' AND NEW."status" IN ('paid'))
        ) THEN
          RAISE EXCEPTION 'Invalid invoice transition from % to % (issued invoices are adjusted with credit notes)', OLD."status", NEW."status"
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" <> 'draft' AND (to_jsonb(NEW) - mutable_after_issue) IS DISTINCT FROM (to_jsonb(OLD) - mutable_after_issue) THEN
          RAISE EXCEPTION 'An issued invoice cannot be modified (number, amounts, patient and coverage are fixed)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."credited_total" < OLD."credited_total" OR NEW."amount_paid" < OLD."amount_paid" THEN
          RAISE EXCEPTION 'Paid and credited amounts can only increase' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."credited_total" > OLD."credited_total" AND OLD."status" = 'draft' THEN
          RAISE EXCEPTION 'Only issued invoices can receive credit notes' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IN ('issued', 'partially_paid', 'paid', 'credited') AND NEW."balance" <> NEW."total" - NEW."amount_paid" - NEW."credited_total" THEN
          RAISE EXCEPTION 'Invoice balance must equal total minus paid minus credited' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'credited' AND (NEW."balance" <> 0 OR NEW."amount_paid" <> 0) THEN
          RAISE EXCEPTION 'Only a fully credited invoice without payments is credited' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "credit_notes" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "credit_notes" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "credit_notes"')
    await queryRunner.query(`
      ALTER TABLE "invoices"
        DROP CONSTRAINT IF EXISTS "chk_invoices_credited",
        DROP CONSTRAINT "chk_invoices_status",
        ADD CONSTRAINT "chk_invoices_status" CHECK ("status" IN ('draft','issued','partially_paid','paid','void')),
        DROP COLUMN "credited_total"
    `)
  }
}
