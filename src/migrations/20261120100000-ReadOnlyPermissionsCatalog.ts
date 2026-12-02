import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * El catálogo global de permisos (sin RLS) solo lo escriben las migraciones.
 * La API (hospital_app) lo lee para asignar permisos a roles, pero no debe poder crearlos, alterarlos ni borrarlos.
 */
export class ReadOnlyPermissionsCatalog20261120100000 implements MigrationInterface {
  name = 'ReadOnlyPermissionsCatalog20261120100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "permissions" FROM hospital_app;
          GRANT SELECT ON "permissions" TO hospital_app;
        END IF;
      END $$;`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON "permissions" TO hospital_app;
        END IF;
      END $$;`)
  }
}
