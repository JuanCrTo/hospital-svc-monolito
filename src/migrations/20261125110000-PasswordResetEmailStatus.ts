import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Estado del correo de «olvidé mi contraseña» / enlace enviado por un administrador, igual que en `user_invitations`:
 * lo escribe el consumidor de correos (y el webhook de Mailgun ante rebotes). Es solo para auditoría y soporte interno:
 * el endpoint público responde siempre lo mismo y nunca lo expone.
 *
 * Los tokens anteriores a esta migración quedan con `email_status` NULL (no se registró); los nuevos nacen `pending`.
 * La tabla sigue sin RLS (credenciales sin hospital obligatorio) y `hospital_app` ya tiene SELECT/INSERT/UPDATE sobre ella.
 */
export class PasswordResetEmailStatus20261125110000 implements MigrationInterface {
  name = 'PasswordResetEmailStatus20261125110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "password_reset_tokens"
        ADD COLUMN "email_status" varchar(10),
        ADD COLUMN "email_error" varchar(300),
        ADD COLUMN "email_updated_at" timestamptz,
        ADD COLUMN "provider_message_id" varchar(255),
        ADD CONSTRAINT "chk_password_reset_tokens_email_status" CHECK ("email_status" IN ('pending', 'sent', 'failed'))
    `)
    // Después de agregar la columna: las filas existentes quedan NULL y solo las nuevas toman el valor por defecto.
    await queryRunner.query(`ALTER TABLE "password_reset_tokens" ALTER COLUMN "email_status" SET DEFAULT 'pending'`)
    await queryRunner.query(
      `CREATE INDEX "idx_password_reset_tokens_provider_message_id" ON "password_reset_tokens" ("provider_message_id") WHERE "provider_message_id" IS NOT NULL`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_password_reset_tokens_provider_message_id"')
    await queryRunner.query(`
      ALTER TABLE "password_reset_tokens"
        DROP CONSTRAINT IF EXISTS "chk_password_reset_tokens_email_status",
        DROP COLUMN IF EXISTS "provider_message_id",
        DROP COLUMN IF EXISTS "email_updated_at",
        DROP COLUMN IF EXISTS "email_error",
        DROP COLUMN IF EXISTS "email_status"
    `)
  }
}
