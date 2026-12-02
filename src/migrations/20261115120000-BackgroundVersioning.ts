import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Antecedentes versionados (Fase 2 · 4.6).
 * - Cada alta, cambio o anulación deja una versión completa en `patient_background_versions` (append-only),
 *   escrita por trigger: ninguna ruta de código puede saltársela.
 * - Control optimista: `version` debe avanzar exactamente de 1 en 1 (el servicio actualiza con WHERE version = esperada),
 *   así dos ediciones simultáneas no se pisan y una edición no puede "des-anular" un registro.
 * - Solo cambian estado y notas; lo clínico (tipo, descripción, CIE-10, paciente...) es inmutable; anulado = sellado; no se borra.
 */
export class BackgroundVersioning20261115120000 implements MigrationInterface {
  name = 'BackgroundVersioning20261115120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_backgrounds"
        ADD COLUMN "version" integer NOT NULL DEFAULT 1,
        ADD COLUMN "updated_by" uuid,
        ADD CONSTRAINT "fk_patient_backgrounds_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE RESTRICT
    `)

    await queryRunner.query(`
      CREATE TABLE "patient_background_versions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "background_id" uuid NOT NULL,
        "version" integer NOT NULL,
        "change_type" varchar(10) NOT NULL,
        "status" varchar(20) NOT NULL,
        "notes" varchar(2000),
        "void_reason" varchar(500),
        "changed_by" uuid NOT NULL,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_patient_background_versions" UNIQUE ("background_id", "version"),
        CONSTRAINT "chk_patient_background_versions_type" CHECK ("change_type" IN ('create', 'update', 'void')),
        CONSTRAINT "fk_patient_background_versions_background" FOREIGN KEY ("background_id") REFERENCES "patient_backgrounds" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_background_versions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_background_versions_user" FOREIGN KEY ("changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('ALTER TABLE "patient_background_versions" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "patient_background_versions_tenant_isolation" ON "patient_background_versions"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
      WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_patient_background_versions_immutable" BEFORE UPDATE OR DELETE ON "patient_background_versions" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    // Versión inicial de lo existente (el estado actual; el historial previo solo vive en la bitácora).
    await queryRunner.query(`
      INSERT INTO "patient_background_versions" ("tenant_id", "background_id", "version", "change_type", "status", "notes", "void_reason", "changed_by", "changed_at")
      SELECT "tenant_id", "id", 1, CASE WHEN "voided_at" IS NULL THEN 'create' ELSE 'void' END, "status", "notes", "void_reason",
             coalesce("voided_by", "recorded_by"), coalesce("voided_at", "created_at")
      FROM "patient_backgrounds"
    `)

    await queryRunner.query(`
      CREATE FUNCTION background_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        mutable text[] := ARRAY['status', 'notes', 'voided_at', 'voided_by', 'void_reason', 'version', 'updated_by', 'updated_at'];
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Patient background records cannot be deleted (void them instead)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."voided_at" IS NOT NULL THEN
          RAISE EXCEPTION 'Voided background record cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
          RAISE EXCEPTION 'Only status and notes of a background record can change; register a new record instead'
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."version" <> OLD."version" + 1 THEN
          RAISE EXCEPTION 'Background record version must advance by one (concurrent edit?)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."voided_at" IS NULL AND NEW."updated_by" IS NULL THEN
          RAISE EXCEPTION 'updated_by is required to change a background record' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_patient_backgrounds_guard" BEFORE UPDATE OR DELETE ON "patient_backgrounds" FOR EACH ROW EXECUTE FUNCTION background_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION background_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "patient_background_versions" ("tenant_id", "background_id", "version", "change_type", "status", "notes", "void_reason", "changed_by")
        VALUES (
          NEW."tenant_id", NEW."id", NEW."version",
          CASE WHEN TG_OP = 'INSERT' THEN 'create' WHEN NEW."voided_at" IS NOT NULL THEN 'void' ELSE 'update' END,
          NEW."status", NEW."notes", NEW."void_reason",
          CASE WHEN TG_OP = 'INSERT' THEN NEW."recorded_by" WHEN NEW."voided_at" IS NOT NULL THEN NEW."voided_by" ELSE NEW."updated_by" END
        );
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_patient_backgrounds_snapshot" AFTER INSERT OR UPDATE ON "patient_backgrounds" FOR EACH ROW EXECUTE FUNCTION background_snapshot()'
    )

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "patient_background_versions" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "patient_background_versions" FROM hospital_app;
          REVOKE DELETE ON "patient_backgrounds" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_patient_backgrounds_snapshot" ON "patient_backgrounds"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_patient_backgrounds_guard" ON "patient_backgrounds"')
    await queryRunner.query('DROP FUNCTION IF EXISTS background_snapshot()')
    await queryRunner.query('DROP FUNCTION IF EXISTS background_guard()')
    await queryRunner.query('DROP TABLE IF EXISTS "patient_background_versions"')
    await queryRunner.query(
      'ALTER TABLE "patient_backgrounds" DROP CONSTRAINT IF EXISTS "fk_patient_backgrounds_updated_by", DROP COLUMN "updated_by", DROP COLUMN "version"'
    )
  }
}
