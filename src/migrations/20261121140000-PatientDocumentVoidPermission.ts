import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Anular un documento del paciente (borrado lógico con motivo) deja de ir con `document:write`: pasa a `document:void`.
 * Así enfermería jefe y autorizaciones pueden cargar soportes sin poder retirarlos de la historia.
 * Los roles que ya anulaban (médico, admisiones) y `tenant_admin` conservan la capacidad.
 */
const GRANT_TO = ['tenant_admin', 'physician', 'admissions']

export class PatientDocumentVoidPermission20261121140000 implements MigrationInterface {
  name = 'PatientDocumentVoidPermission20261121140000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ($1, $2) ON CONFLICT ("code") DO NOTHING`, [
      'document:void',
      'Anular documentos del paciente (con motivo)'
    ])
    for (const roleCode of GRANT_TO) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p WHERE r."code" = $1 AND p."code" = 'document:void' ON CONFLICT DO NOTHING`,
        [roleCode]
      )
      await queryRunner.query(
        `UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
         WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id" WHERE r."code" = $1)`,
        [roleCode]
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
       WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "role_permissions" rp ON rp."role_id" = mr."role_id"
                      JOIN "permissions" p ON p."id" = rp."permission_id" WHERE p."code" = 'document:void')`
    )
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'document:void')`)
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = 'document:void'`)
  }
}
