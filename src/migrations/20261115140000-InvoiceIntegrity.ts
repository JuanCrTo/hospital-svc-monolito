import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Integridad de facturas (Fase 3 · 8.1–8.2). Respaldo en BD de las reglas del servicio:
 * - Borrador: editable. Emitida: solo cambian estado, pagado/saldo y datos de anulación; número, montos, paciente,
 *   cobertura y fechas de emisión quedan fijos. Anulada: sellada. Ninguna factura se borra.
 * - Transiciones: draft→issued|void, issued→partially_paid|paid|void, partially_paid→partially_paid|paid.
 *   Solo se anula sin pagos; en emitidas el saldo siempre es total − pagado.
 * - Líneas: solo se insertan/modifican/borran mientras la factura es borrador (bloqueo compartido sobre la factura,
 *   así una edición no puede colarse durante la emisión).
 */
export class InvoiceIntegrity20261115140000 implements MigrationInterface {
  name = 'InvoiceIntegrity20261115140000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        mutable_after_issue text[] := ARRAY['status', 'amount_paid', 'balance', 'paid_at', 'voided_at', 'voided_by', 'void_reason', 'updated_at'];
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Invoices cannot be deleted (void them instead)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" = 'void' THEN
          RAISE EXCEPTION 'Invoice % is void and can no longer change', OLD."id" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'draft' AND NEW."status" IN ('issued', 'void'))
          OR (OLD."status" = 'issued' AND NEW."status" IN ('partially_paid', 'paid', 'void'))
          OR (OLD."status" = 'partially_paid' AND NEW."status" IN ('paid'))
        ) THEN
          RAISE EXCEPTION 'Invalid invoice transition from % to %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" <> 'draft' AND (to_jsonb(NEW) - mutable_after_issue) IS DISTINCT FROM (to_jsonb(OLD) - mutable_after_issue) THEN
          RAISE EXCEPTION 'An issued invoice cannot be modified (number, amounts, patient and coverage are fixed)'
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'void' AND NEW."amount_paid" <> 0 THEN
          RAISE EXCEPTION 'An invoice with payments cannot be voided' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IN ('issued', 'partially_paid', 'paid') AND NEW."balance" <> NEW."total" - NEW."amount_paid" THEN
          RAISE EXCEPTION 'Invoice balance must equal total minus paid amount' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query('CREATE TRIGGER "trg_invoices_guard" BEFORE UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION invoice_guard()')

    await queryRunner.query(`
      CREATE FUNCTION invoice_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        invoice_status text;
      BEGIN
        SELECT i."status" INTO invoice_status FROM "invoices" i
        WHERE i."id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."invoice_id" ELSE NEW."invoice_id" END
        FOR SHARE;
        IF invoice_status IS DISTINCT FROM 'draft' THEN
          RAISE EXCEPTION 'Invoice lines can only change while the invoice is a draft (status: %)', coalesce(invoice_status, 'missing')
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'UPDATE' AND NEW."invoice_id" IS DISTINCT FROM OLD."invoice_id" THEN
          RAISE EXCEPTION 'Invoice lines cannot move between invoices' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_invoice_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "invoice_lines" FOR EACH ROW EXECUTE FUNCTION invoice_lines_guard()'
    )
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          REVOKE DELETE ON "invoices" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_invoice_lines_guard" ON "invoice_lines"')
    await queryRunner.query('DROP FUNCTION IF EXISTS invoice_lines_guard()')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_invoices_guard" ON "invoices"')
    await queryRunner.query('DROP FUNCTION IF EXISTS invoice_guard()')
  }
}
