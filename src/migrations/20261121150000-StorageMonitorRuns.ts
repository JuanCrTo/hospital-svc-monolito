import { MigrationInterface, QueryRunner } from 'typeorm'

const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Monitoreo de almacenamiento (Cloudinary): una fila por ejecución con el uso del proveedor, los totales por hospital,
 * los huérfanos y los avisos (umbral de cuota/créditos o huérfanos). Solo cifras y carpetas: ningún dato de pacientes.
 * Solo la plataforma la lee o escribe (RLS); las filas no se modifican.
 */
export class StorageMonitorRuns20261121150000 implements MigrationInterface {
  name = 'StorageMonitorRuns20261121150000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "storage_monitor_runs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "ran_at" timestamptz NOT NULL DEFAULT now(),
        "trigger" varchar(10) NOT NULL,
        "provider" varchar(20) NOT NULL,
        "status" varchar(10) NOT NULL,
        "orphans_checked" boolean NOT NULL DEFAULT false,
        "orphan_count" integer,
        "metrics" jsonb NOT NULL DEFAULT '[]',
        "tenants" jsonb NOT NULL DEFAULT '[]',
        "orphan_folders" jsonb NOT NULL DEFAULT '[]',
        "alerts" jsonb NOT NULL DEFAULT '[]',
        "error" varchar(300),
        "duration_ms" integer NOT NULL DEFAULT 0,
        "requested_by" uuid,
        CONSTRAINT "chk_storage_monitor_runs_trigger" CHECK ("trigger" IN ('scheduled', 'manual')),
        CONSTRAINT "chk_storage_monitor_runs_status" CHECK ("status" IN ('ok', 'warning', 'critical', 'error'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_storage_monitor_runs_ran_at" ON "storage_monitor_runs" ("ran_at" DESC)')
    await queryRunner.query(`
      CREATE TRIGGER "trg_storage_monitor_runs_immutable" BEFORE UPDATE OR DELETE ON "storage_monitor_runs"
      FOR EACH ROW EXECUTE FUNCTION prevent_modification()
    `)
    await queryRunner.query('ALTER TABLE "storage_monitor_runs" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query('ALTER TABLE "storage_monitor_runs" FORCE ROW LEVEL SECURITY')
    await queryRunner.query(`CREATE POLICY "storage_monitor_runs_platform" ON "storage_monitor_runs" USING (${PLATFORM}) WITH CHECK (${PLATFORM})`)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "storage_monitor_runs" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "storage_monitor_runs" FROM hospital_app;
        END IF;
      END $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "storage_monitor_runs"')
  }
}
