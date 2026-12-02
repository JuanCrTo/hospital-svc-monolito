import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Integridad de citas en BD (Fase 4 · 9, punto 1), independiente de cualquier bloqueo en la aplicación:
 * - Un profesional no puede tener dos citas activas que se crucen, en NINGUNA sede del hospital.
 * - Un paciente tampoco.
 * - Las agendas activas de un profesional no se solapan (mismo día de la semana), en ninguna sede.
 * - Máquina de estados: scheduled → checked_in | cancelled | no_show; checked_in → completed | no_show;
 *   los estados finales son inmutables; la cancelación exige motivo; solo se reprograma una cita agendada;
 *   las citas no se borran.
 * Los solapamientos devuelven 23P01 (exclusion_violation) → 409; las transiciones inválidas, 23001 → 409.
 */
export class AppointmentIntegrity20261116120000 implements MigrationInterface {
  name = 'AppointmentIntegrity20261116120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist')
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'timerange') THEN
          CREATE TYPE timerange AS RANGE (subtype = time);
        END IF;
      END $$
    `)

    // Diagnóstico claro si ya hay datos inconsistentes (la restricción no podría crearse).
    await queryRunner.query(`
      DO $$
      DECLARE overlap_count integer;
      BEGIN
        PERFORM set_config('app.is_platform', 'true', true);
        SELECT count(*) INTO overlap_count
        FROM "appointments" a JOIN "appointments" b
          ON a."id" < b."id" AND a."tenant_id" = b."tenant_id"
         AND (a."provider_user_id" = b."provider_user_id" OR a."patient_id" = b."patient_id")
         AND a."status" IN ('scheduled','checked_in') AND b."status" IN ('scheduled','checked_in')
         AND tstzrange(a."starts_at", a."ends_at") && tstzrange(b."starts_at", b."ends_at");
        IF overlap_count > 0 THEN
          RAISE EXCEPTION 'There are % pair(s) of overlapping active appointments; resolve them before applying this migration', overlap_count;
        END IF;
      END $$
    `)

    await queryRunner.query(`
      ALTER TABLE "appointments"
        ADD CONSTRAINT "ex_appointments_provider_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "provider_user_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&
        ) WHERE ("status" IN ('scheduled', 'checked_in')),
        ADD CONSTRAINT "ex_appointments_patient_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "patient_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&
        ) WHERE ("status" IN ('scheduled', 'checked_in')),
        ADD CONSTRAINT "chk_appointments_cancellation" CHECK (
          "status" <> 'cancelled' OR ("canceled_at" IS NOT NULL AND length(btrim(coalesce("cancellation_reason", ''))) > 0)
        ) NOT VALID
    `)

    await queryRunner.query(`
      ALTER TABLE "provider_schedules"
        ADD CONSTRAINT "ex_provider_schedules_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "provider_user_id" WITH =, "weekday" WITH =, timerange("start_time", "end_time") WITH &&
        ) WHERE ("status" = 'active')
    `)

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION appointment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Appointments cannot be deleted; cancel them instead' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'scheduled' THEN
            RAISE EXCEPTION 'A new appointment must start as scheduled' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;

        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id" OR NEW."provider_user_id" IS DISTINCT FROM OLD."provider_user_id"
           OR NEW."created_by" IS DISTINCT FROM OLD."created_by" OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Appointment identity (hospital, facility, patient, provider, author) cannot change' USING ERRCODE = 'restrict_violation';
        END IF;

        -- Borrado de una agenda (FK ON DELETE SET NULL): permitido en cualquier estado, sin más cambios.
        IF NEW."schedule_id" IS NULL AND OLD."schedule_id" IS NOT NULL AND NEW."status" = OLD."status"
           AND NEW."starts_at" = OLD."starts_at" AND NEW."ends_at" = OLD."ends_at" THEN
          RETURN NEW;
        END IF;

        IF OLD."status" IN ('cancelled', 'completed', 'no_show') THEN
          RAISE EXCEPTION 'Appointment is % and can no longer change', OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'scheduled' AND NEW."status" IN ('checked_in', 'cancelled', 'no_show'))
          OR (OLD."status" = 'checked_in' AND NEW."status" IN ('completed', 'no_show'))
        ) THEN
          RAISE EXCEPTION 'Invalid appointment transition % -> %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;

        IF (NEW."starts_at" IS DISTINCT FROM OLD."starts_at" OR NEW."ends_at" IS DISTINCT FROM OLD."ends_at"
            OR NEW."schedule_id" IS DISTINCT FROM OLD."schedule_id")
           AND NOT (OLD."status" = 'scheduled' AND NEW."status" = 'scheduled') THEN
          RAISE EXCEPTION 'Only a scheduled appointment can be rescheduled' USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."status" = 'cancelled' AND (NEW."canceled_at" IS NULL OR length(btrim(coalesce(NEW."cancellation_reason", ''))) = 0) THEN
          RAISE EXCEPTION 'A cancellation requires a reason' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" <> 'cancelled' AND (NEW."canceled_at" IS NOT NULL OR NEW."cancellation_reason" IS NOT NULL) THEN
          RAISE EXCEPTION 'Only a cancelled appointment carries cancellation data' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_appointment_guard"
      BEFORE INSERT OR UPDATE OR DELETE ON "appointments"
      FOR EACH ROW EXECUTE FUNCTION appointment_guard()
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_appointment_guard" ON "appointments"')
    await queryRunner.query('DROP FUNCTION IF EXISTS appointment_guard()')
    await queryRunner.query('ALTER TABLE "provider_schedules" DROP CONSTRAINT IF EXISTS "ex_provider_schedules_overlap"')
    await queryRunner.query(`
      ALTER TABLE "appointments"
        DROP CONSTRAINT IF EXISTS "chk_appointments_cancellation",
        DROP CONSTRAINT IF EXISTS "ex_appointments_patient_overlap",
        DROP CONSTRAINT IF EXISTS "ex_appointments_provider_overlap"
    `)
    await queryRunner.query('DROP TYPE IF EXISTS timerange')
  }
}
