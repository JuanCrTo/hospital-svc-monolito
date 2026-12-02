import { MigrationInterface, QueryRunner } from 'typeorm'

/** Tokens de restablecimiento de contraseña de un solo uso (solo se guarda el hash). */
export class CreatePasswordResetTokens20261114160000 implements MigrationInterface {
  name = 'CreatePasswordResetTokens20261114160000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "password_reset_tokens" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "token_hash" char(64) NOT NULL,
        "origin" varchar(10) NOT NULL,
        "requested_by" uuid,
        "tenant_id" uuid,
        "expires_at" timestamptz NOT NULL,
        "used_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_password_reset_tokens_hash" UNIQUE ("token_hash"),
        CONSTRAINT "fk_password_reset_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_password_reset_tokens_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "fk_password_reset_tokens_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_password_reset_tokens_origin" CHECK ("origin" IN ('self', 'admin')),
        CONSTRAINT "chk_password_reset_tokens_expiry" CHECK ("expires_at" > "created_at")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_password_reset_tokens_user" ON "password_reset_tokens" ("user_id", "created_at")')
    // Igual que refresh_tokens: tabla de credenciales sin tenant obligatorio (sin RLS); la API accede solo por hash.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "password_reset_tokens" TO hospital_app;
          REVOKE DELETE ON "password_reset_tokens" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "password_reset_tokens"')
  }
}
