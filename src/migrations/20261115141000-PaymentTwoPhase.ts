import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Pagos en línea en dos fases (Fase 3 · 8.4): reserva `pending` con clave de idempotencia → cobro en la pasarela
 * FUERA de la transacción → confirmación. Una clave = un solo pago (reintentos del cliente no cobran dos veces).
 */
export class PaymentTwoPhase20261115141000 implements MigrationInterface {
  name = 'PaymentTwoPhase20261115141000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payments"
        ADD COLUMN "idempotency_key" varchar(100),
        ADD COLUMN "gateway_requested_at" timestamptz,
        ADD COLUMN "confirmed_at" timestamptz
    `)
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_payments_tenant_idempotency" ON "payments" ("tenant_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL'
    )
    await queryRunner.query(`CREATE INDEX "idx_payments_pending" ON "payments" ("gateway_requested_at") WHERE "status" = 'pending'`)
    // Un pago resuelto no vuelve atrás ni cambia de monto/factura.
    await queryRunner.query(`
      CREATE FUNCTION payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Payments cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."invoice_id" IS DISTINCT FROM OLD."invoice_id" OR NEW."amount" IS DISTINCT FROM OLD."amount"
           OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id" THEN
          RAISE EXCEPTION 'Payment invoice, amount and patient cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" IN ('rejected', 'refunded') OR (OLD."status" = 'approved' AND NEW."status" NOT IN ('approved', 'refunded')) THEN
          RAISE EXCEPTION 'Payment % cannot go from % to %', OLD."id", OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    // Sustituye al trigger append-only original: ahora un pago `pending` debe poder confirmarse o rechazarse.
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_payments_immutable" ON "payments"')
    await queryRunner.query('CREATE TRIGGER "trg_payments_guard" BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION payment_guard()')
    // La confirmación bloquea el pago (FOR UPDATE exige privilegio UPDATE); payment_guard limita qué puede cambiar.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "payments" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "payments" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_payments_guard" ON "payments"')
    await queryRunner.query(
      'CREATE TRIGGER "trg_payments_immutable" BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )
    await queryRunner.query('DROP FUNCTION IF EXISTS payment_guard()')
    await queryRunner.query('DROP INDEX IF EXISTS "idx_payments_pending"')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_payments_tenant_idempotency"')
    await queryRunner.query('ALTER TABLE "payments" DROP COLUMN "confirmed_at", DROP COLUMN "gateway_requested_at", DROP COLUMN "idempotency_key"')
  }
}
