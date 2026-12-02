import { MigrationInterface, QueryRunner } from 'typeorm'

const PERMISSIONS: Array<[string, string]> = [
  ['patient:access_all', 'Acceso clínico a cualquier paciente sin relación de atención (dirección médica, auditoría)'],
  ['appointment:manage', 'Gestionar agendas de otros profesionales']
]

/** Permisos del control por relación de atención (ABAC) y de la regla "solo propio" en agendas. */
export class RbacHardening20261114150000 implements MigrationInterface {
  name = 'RbacHardening20261114150000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [code, description] of PERMISSIONS) {
      await queryRunner.query('INSERT INTO "permissions" ("code", "description") VALUES ($1, $2) ON CONFLICT ("code") DO NOTHING', [
        code,
        description
      ])
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query('DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))', [
      codes
    ])
    await queryRunner.query('DELETE FROM "permissions" WHERE "code" = ANY($1)', [codes])
  }
}
