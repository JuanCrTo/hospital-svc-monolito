import { MigrationInterface, QueryRunner } from 'typeorm'

/** Estado del correo de cada invitación: lo escribe el consumidor de correos para que las pantallas avisen si no salió. */
export class InvitationEmailStatus20261120110000 implements MigrationInterface {
  name = 'InvitationEmailStatus20261120110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user_invitations"
        ADD COLUMN "email_status" varchar(10) NOT NULL DEFAULT 'pending',
        ADD COLUMN "email_error" varchar(300),
        ADD COLUMN "email_updated_at" timestamptz,
        ADD CONSTRAINT "chk_user_invitations_email_status" CHECK ("email_status" IN ('pending', 'sent', 'failed'))
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user_invitations"
        DROP CONSTRAINT "chk_user_invitations_email_status",
        DROP COLUMN "email_updated_at",
        DROP COLUMN "email_error",
        DROP COLUMN "email_status"
    `)
  }
}
