import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Seguridad del paciente (Fase 2 · 6.3): un paciente no puede tener dos hospitalizaciones activas a la vez
 * (ni la misma consulta originar dos). Lo garantiza la BD con índices únicos parciales, también bajo concurrencia.
 * Además: las enmiendas de notas de enfermería pasan a ser inmutables (como las notas originales).
 *
 * Si ya existen duplicados activos, la migración se detiene y los lista: deben resolverse (egreso) antes de aplicarla.
 */
export class PreventDoubleAdmission20261115101000 implements MigrationInterface {
  name = 'PreventDoubleAdmission20261115101000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        dup_patients text;
        dup_encounters text;
      BEGIN
        SELECT string_agg(patient_id::text, ', ') INTO dup_patients FROM (
          SELECT tenant_id, patient_id FROM admissions WHERE status = 'active' GROUP BY tenant_id, patient_id HAVING count(*) > 1
        ) d;
        SELECT string_agg(encounter_id::text, ', ') INTO dup_encounters FROM (
          SELECT encounter_id FROM admissions WHERE status = 'active' GROUP BY encounter_id HAVING count(*) > 1
        ) d;
        IF dup_patients IS NOT NULL OR dup_encounters IS NOT NULL THEN
          RAISE EXCEPTION 'Duplicate active admissions found (patients: %; encounters: %). Discharge the duplicates before migrating.',
            coalesce(dup_patients, '-'), coalesce(dup_encounters, '-');
        END IF;
      END
      $$
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_admissions_active_patient" ON "admissions" ("tenant_id", "patient_id") WHERE "status" = 'active'`
    )
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_admissions_active_encounter" ON "admissions" ("encounter_id") WHERE "status" = 'active'`)
    await queryRunner.query(`ALTER TABLE "admissions" ADD CONSTRAINT "chk_admissions_status" CHECK ("status" IN ('active', 'discharged'))`)
    await queryRunner.query(
      `ALTER TABLE "admissions" ADD CONSTRAINT "chk_admissions_discharged" CHECK ("status" <> 'discharged' OR "discharged_at" IS NOT NULL)`
    )

    await queryRunner.query(`
      CREATE TRIGGER "trg_nursing_note_amendments_immutable" BEFORE UPDATE OR DELETE ON "nursing_note_amendments"
      FOR EACH ROW EXECUTE FUNCTION prevent_modification()
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_nursing_note_amendments_immutable" ON "nursing_note_amendments"')
    await queryRunner.query('ALTER TABLE "admissions" DROP CONSTRAINT IF EXISTS "chk_admissions_discharged"')
    await queryRunner.query('ALTER TABLE "admissions" DROP CONSTRAINT IF EXISTS "chk_admissions_status"')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_admissions_active_encounter"')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_admissions_active_patient"')
  }
}
