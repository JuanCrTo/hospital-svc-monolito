import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Urgencias ↔ hospitalización (Fase 2 · 6.1) y filas terminales selladas (6.7).
 * - Un egreso de urgencias por "hospitalizacion" debe apuntar a la admisión real del paciente (FK + CHECK).
 *   El CHECK es NOT VALID: no invalida visitas históricas, pero se exige en toda visita nueva o modificada.
 * - Visitas `egresado`/`cancelado` y admisiones `discharged` ya no cambian; ninguna de las dos se borra.
 */
export class EmergencyAdmissionLink20261115123000 implements MigrationInterface {
  name = 'EmergencyAdmissionLink20261115123000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "emergency_visits"
        ADD COLUMN "admission_id" uuid,
        ADD CONSTRAINT "fk_emergency_visits_admission" FOREIGN KEY ("admission_id") REFERENCES "admissions" ("id") ON DELETE RESTRICT
    `)
    await queryRunner.query(`
      ALTER TABLE "emergency_visits" ADD CONSTRAINT "chk_emergency_visits_hospitalized"
      CHECK ("disposition" IS DISTINCT FROM 'hospitalizacion' OR "admission_id" IS NOT NULL) NOT VALID
    `)
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_emergency_visits_admission" ON "emergency_visits" ("admission_id") WHERE "admission_id" IS NOT NULL'
    )

    await queryRunner.query(`
      CREATE FUNCTION terminal_row_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
        END IF;
        IF (TG_TABLE_NAME = 'emergency_visits' AND OLD."status" IN ('egresado', 'cancelado'))
           OR (TG_TABLE_NAME = 'admissions' AND OLD."status" = 'discharged') THEN
          RAISE EXCEPTION '% % is closed (%) and can no longer change', TG_TABLE_NAME, OLD."id", OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."patient_id" IS DISTINCT FROM OLD."patient_id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" THEN
          RAISE EXCEPTION '% patient/facility cannot change', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_emergency_visits_terminal" BEFORE UPDATE OR DELETE ON "emergency_visits" FOR EACH ROW EXECUTE FUNCTION terminal_row_guard()'
    )
    await queryRunner.query(
      'CREATE TRIGGER "trg_admissions_terminal" BEFORE UPDATE OR DELETE ON "admissions" FOR EACH ROW EXECUTE FUNCTION terminal_row_guard()'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_admissions_terminal" ON "admissions"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_emergency_visits_terminal" ON "emergency_visits"')
    await queryRunner.query('DROP FUNCTION IF EXISTS terminal_row_guard()')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_emergency_visits_admission"')
    await queryRunner.query(`
      ALTER TABLE "emergency_visits"
        DROP CONSTRAINT IF EXISTS "chk_emergency_visits_hospitalized",
        DROP CONSTRAINT IF EXISTS "fk_emergency_visits_admission",
        DROP COLUMN "admission_id"
    `)
  }
}
