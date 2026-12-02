import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Integridad médico-legal del encuentro (Fase 2 · 4.1–4.3 y 4.5).
 *
 * 1. Encuentro cerrado = registro clínico sellado: solo admite ENMIENDAS (notas y diagnósticos con `amends_*_id` + motivo).
 *    Lo exige un trigger `BEFORE INSERT` en las tablas hijas que bloquea el encuentro en modo compartido (FOR SHARE):
 *    un cierre simultáneo espera o hace esperar al INSERT, así que ya no puede colarse un registro nuevo tras el cierre.
 * 2. El encuentro en sí: no se borra; tras el cierre no cambia nada; nunca cambian paciente, profesional, sede ni cita;
 *    el cierre exige `closed_at` y `closed_by`.
 * 3. Enmiendas lineales: cada versión tiene como máximo un sucesor (índice único), así nunca hay dos versiones vigentes.
 *
 * Los rechazos usan SQLSTATE 23001 (restrict_violation), que la API traduce a 409.
 */
export class EncounterClosureIntegrity20261115110000 implements MigrationInterface {
  name = 'EncounterClosureIntegrity20261115110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 3. Enmiendas lineales (con verificación previa de datos existentes) ─────
    await queryRunner.query(`
      DO $$
      DECLARE
        notes text;
        diagnoses text;
      BEGIN
        SELECT string_agg(amends_note_id::text, ', ') INTO notes FROM (
          SELECT amends_note_id FROM clinical_notes WHERE amends_note_id IS NOT NULL GROUP BY amends_note_id HAVING count(*) > 1
        ) d;
        SELECT string_agg(amends_diagnosis_id::text, ', ') INTO diagnoses FROM (
          SELECT amends_diagnosis_id FROM diagnoses WHERE amends_diagnosis_id IS NOT NULL GROUP BY amends_diagnosis_id HAVING count(*) > 1
        ) d;
        IF notes IS NOT NULL OR diagnoses IS NOT NULL THEN
          RAISE EXCEPTION 'Records amended more than once (notes: %; diagnoses: %). Review them before migrating.',
            coalesce(notes, '-'), coalesce(diagnoses, '-');
        END IF;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_clinical_notes_single_successor" ON "clinical_notes" ("amends_note_id") WHERE "amends_note_id" IS NOT NULL'
    )
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_diagnoses_single_successor" ON "diagnoses" ("amends_diagnosis_id") WHERE "amends_diagnosis_id" IS NOT NULL'
    )

    // ── 1. Inserciones sobre encuentros cerrados ───────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION enforce_encounter_writable() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        encounter_status text;
        is_amendment boolean := false;
      BEGIN
        SELECT e."status" INTO encounter_status FROM "encounters" e WHERE e."id" = NEW."encounter_id" FOR SHARE;
        IF encounter_status IS NULL THEN
          RAISE EXCEPTION 'Encounter % not found', NEW."encounter_id" USING ERRCODE = 'restrict_violation';
        END IF;
        IF encounter_status = 'open' THEN
          RETURN NEW;
        END IF;
        IF TG_TABLE_NAME = 'clinical_notes' THEN
          is_amendment := NEW."amends_note_id" IS NOT NULL;
        ELSIF TG_TABLE_NAME = 'diagnoses' THEN
          is_amendment := NEW."amends_diagnosis_id" IS NOT NULL;
        END IF;
        IF is_amendment THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Encounter is closed: only amendments (with reason) can be added to %', TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END
      $$
    `)
    for (const table of ['clinical_notes', 'diagnoses', 'vital_signs', 'prescriptions', 'procedures', 'clinical_orders']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_encounter_writable" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION enforce_encounter_writable()`
      )
    }

    // ── 2. Inmutabilidad del encuentro ──────────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION encounter_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Encounters cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" = 'closed' THEN
          RAISE EXCEPTION 'Encounter % is closed and can no longer change (use amendments)', OLD."id" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id"
           OR NEW."provider_user_id" IS DISTINCT FROM OLD."provider_user_id"
           OR NEW."appointment_id" IS DISTINCT FROM OLD."appointment_id"
           OR NEW."opened_at" IS DISTINCT FROM OLD."opened_at"
           OR NEW."opened_by" IS DISTINCT FROM OLD."opened_by"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Encounter identity (patient, provider, facility, appointment, opening) cannot change'
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'closed' AND (NEW."closed_at" IS NULL OR NEW."closed_by" IS NULL) THEN
          RAISE EXCEPTION 'Closing an encounter requires closed_at and closed_by' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_encounters_guard" BEFORE UPDATE OR DELETE ON "encounters" FOR EACH ROW EXECUTE FUNCTION encounter_guard()'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_encounters_guard" ON "encounters"')
    await queryRunner.query('DROP FUNCTION IF EXISTS encounter_guard()')
    for (const table of ['clinical_notes', 'diagnoses', 'vital_signs', 'prescriptions', 'procedures', 'clinical_orders']) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_${table}_encounter_writable" ON "${table}"`)
    }
    await queryRunner.query('DROP FUNCTION IF EXISTS enforce_encounter_writable()')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_diagnoses_single_successor"')
    await queryRunner.query('DROP INDEX IF EXISTS "uq_clinical_notes_single_successor"')
  }
}
