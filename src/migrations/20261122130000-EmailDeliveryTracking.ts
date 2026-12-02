import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Seguimiento de la entrega de correos (rebotes y quejas que Mailgun avisa por webhook).
 *
 * - `provider_message_id` en `patient_email_dispatches` y `user_invitations`: el `Message-Id` que Mailgun devuelve al
 *   aceptar el correo (sin `<>`). El webhook lo usa para encontrar el envío y marcarlo `failed` si rebota.
 * - `email_suppressions`: direcciones a las que no se vuelve a enviar (rebote permanente, queja o baja). Es GLOBAL, no
 *   por hospital: el dominio remitente y su reputación son de toda la plataforma, y una dirección que no existe o que
 *   marcó spam lo hace para cualquier hospital que le escriba. No guarda la dirección: solo su SHA-256 (minúsculas, sin
 *   espacios), así que no es dato personal legible ni filtra a qué hospital pertenece la persona. Sin RLS por no tener
 *   datos de ningún hospital; la API solo lee, inserta y actualiza.
 */
export class EmailDeliveryTracking20261122130000 implements MigrationInterface {
  name = 'EmailDeliveryTracking20261122130000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['patient_email_dispatches', 'user_invitations']) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD COLUMN "provider_message_id" varchar(255)`)
      await queryRunner.query(
        `CREATE INDEX "idx_${table}_provider_message_id" ON "${table}" ("provider_message_id") WHERE "provider_message_id" IS NOT NULL`
      )
    }
    await queryRunner.query(`
      CREATE TABLE "email_suppressions" (
        "email_hash" char(64) PRIMARY KEY,
        "reason" varchar(20) NOT NULL,
        "detail" varchar(300),
        "events" integer NOT NULL DEFAULT 1,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_email_suppressions_reason" CHECK ("reason" IN ('bounce', 'complaint', 'unsubscribe')),
        CONSTRAINT "chk_email_suppressions_hash" CHECK ("email_hash" ~ '^[0-9a-f]{64}$')
      )
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "email_suppressions" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "email_suppressions" FROM hospital_app;
        END IF;
      END $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "email_suppressions"')
    for (const table of ['patient_email_dispatches', 'user_invitations']) {
      await queryRunner.query(`DROP INDEX IF EXISTS "idx_${table}_provider_message_id"`)
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "provider_message_id"`)
    }
  }
}
