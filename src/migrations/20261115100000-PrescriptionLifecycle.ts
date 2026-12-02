import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Seguridad del paciente (Fase 2 · 5.6): una prescripción se dispensa UNA sola vez.
 * - Estado `activa` → `dispensada` | `anulada` (terminales), con quién y cuándo.
 * - Trigger: la prescripción solo admite esa transición (sin cambiar paciente, encuentro, prescriptor ni indicaciones)
 *   y no se puede borrar; sus líneas son inmutables.
 * - Datos existentes: las prescripciones con movimientos de dispensación quedan como `dispensada`.
 */
export class PrescriptionLifecycle20261115100000 implements MigrationInterface {
  name = 'PrescriptionLifecycle20261115100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "prescriptions"
        ADD COLUMN "status" varchar(20) NOT NULL DEFAULT 'activa',
        ADD COLUMN "dispensed_at" timestamptz,
        ADD COLUMN "dispensed_by" uuid,
        ADD COLUMN "cancelled_at" timestamptz,
        ADD COLUMN "cancelled_by" uuid,
        ADD COLUMN "cancel_reason" varchar(500),
        ADD CONSTRAINT "fk_prescriptions_dispensed_by" FOREIGN KEY ("dispensed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_prescriptions_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users" ("id") ON DELETE RESTRICT
    `)

    // Backfill: dispensadas según el historial de inventario (la primera dispensación registrada).
    await queryRunner.query(`
      UPDATE "prescriptions" p
      SET "status" = 'dispensada', "dispensed_at" = d."first_at", "dispensed_by" = d."performed_by"
      FROM (
        SELECT DISTINCT ON ("reference_id") "reference_id", "created_at" AS "first_at", "performed_by"
        FROM "stock_movements"
        WHERE "movement_type" = 'dispense' AND "reference_id" IS NOT NULL
        ORDER BY "reference_id", "created_at"
      ) d
      WHERE d."reference_id" = p."id"
    `)

    await queryRunner.query(`
      ALTER TABLE "prescriptions"
        ADD CONSTRAINT "chk_prescriptions_status" CHECK ("status" IN ('activa', 'dispensada', 'anulada')),
        ADD CONSTRAINT "chk_prescriptions_dispensed" CHECK ("status" <> 'dispensada' OR ("dispensed_at" IS NOT NULL AND "dispensed_by" IS NOT NULL)),
        ADD CONSTRAINT "chk_prescriptions_cancelled" CHECK (
          "status" <> 'anulada' OR ("cancelled_at" IS NOT NULL AND "cancelled_by" IS NOT NULL AND length(trim("cancel_reason")) >= 10)
        )
    `)
    await queryRunner.query(`CREATE INDEX "idx_prescriptions_status" ON "prescriptions" ("tenant_id", "facility_id", "status")`)

    await queryRunner.query(`
      CREATE FUNCTION prescription_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'prescriptions cannot be deleted';
        END IF;
        IF OLD."status" <> 'activa' THEN
          RAISE EXCEPTION 'prescription % is % and can no longer change', OLD."id", OLD."status";
        END IF;
        IF NEW."status" NOT IN ('dispensada', 'anulada')
           OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."encounter_id" IS DISTINCT FROM OLD."encounter_id"
           OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id"
           OR NEW."prescribed_by" IS DISTINCT FROM OLD."prescribed_by"
           OR NEW."instructions" IS DISTINCT FROM OLD."instructions"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'only the transition activa -> dispensada/anulada is allowed on prescriptions';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_prescriptions_guard" BEFORE UPDATE OR DELETE ON "prescriptions"
      FOR EACH ROW EXECUTE FUNCTION prescription_guard()
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_prescription_lines_immutable" BEFORE UPDATE OR DELETE ON "prescription_lines"
      FOR EACH ROW EXECUTE FUNCTION prevent_modification()
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          REVOKE DELETE ON "prescriptions", "prescription_lines" FROM hospital_app;
          REVOKE UPDATE ON "prescription_lines" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_prescription_lines_immutable" ON "prescription_lines"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_prescriptions_guard" ON "prescriptions"')
    await queryRunner.query('DROP FUNCTION IF EXISTS prescription_guard()')
    await queryRunner.query('DROP INDEX IF EXISTS "idx_prescriptions_status"')
    await queryRunner.query(`
      ALTER TABLE "prescriptions"
        DROP CONSTRAINT IF EXISTS "chk_prescriptions_cancelled",
        DROP CONSTRAINT IF EXISTS "chk_prescriptions_dispensed",
        DROP CONSTRAINT IF EXISTS "chk_prescriptions_status",
        DROP COLUMN "cancel_reason", DROP COLUMN "cancelled_by", DROP COLUMN "cancelled_at",
        DROP COLUMN "dispensed_by", DROP COLUMN "dispensed_at", DROP COLUMN "status"
    `)
  }
}
