import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Correos al paciente del portal (resultado nuevo, recordatorio y confirmación de cita).
 *
 * - `patient_email_dispatches`: un registro por envío con su estado (pending → sent / failed; `skipped` cuando el paciente
 *   no quiere correos o el aviso se agrupó en otro). La clave única (hospital, `dedupe_key`) es la que garantiza que un aviso
 *   no se envía dos veces aunque corran varias instancias: el envío se reclama con `INSERT … ON CONFLICT DO NOTHING RETURNING`.
 *   No guarda la dirección de correo ni datos clínicos (solo ids y la hora de la cita).
 * - `patient_email_preferences`: preferencia del paciente (no recibir correos), por hospital y usuario del portal.
 */
export class PatientEmailNotifications20261122120000 implements MigrationInterface {
  name = 'PatientEmailNotifications20261122120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "patient_email_dispatches" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
        "patient_id" uuid NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "kind" varchar(30) NOT NULL,
        "event" varchar(20),
        "dedupe_key" varchar(160) NOT NULL,
        "resource_id" uuid,
        "appointment_starts_at" timestamptz,
        "status" varchar(10) NOT NULL DEFAULT 'pending',
        "error" varchar(300),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_patient_email_dispatches_key" UNIQUE ("tenant_id", "dedupe_key"),
        CONSTRAINT "chk_patient_email_dispatches_kind" CHECK ("kind" IN ('new_result', 'appointment_reminder', 'appointment_confirmation')),
        CONSTRAINT "chk_patient_email_dispatches_event" CHECK ("event" IS NULL OR "event" IN ('created', 'rescheduled', 'cancelled')),
        CONSTRAINT "chk_patient_email_dispatches_status" CHECK ("status" IN ('pending', 'sent', 'failed', 'skipped'))
      )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_patient_email_dispatches_resource" ON "patient_email_dispatches" ("tenant_id", "kind", "resource_id", "created_at" DESC)'
    )
    await queryRunner.query(`
      CREATE TABLE "patient_email_preferences" (
        "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "email_opt_out" boolean NOT NULL DEFAULT false,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("tenant_id", "user_id")
      )
    `)
    for (const table of ['patient_email_dispatches', 'patient_email_preferences']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "patient_email_dispatches", "patient_email_preferences" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "patient_email_dispatches", "patient_email_preferences" FROM hospital_app;
        END IF;
      END $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "patient_email_preferences"')
    await queryRunner.query('DROP TABLE IF EXISTS "patient_email_dispatches"')
  }
}
