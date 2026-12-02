import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Estados de cama (Fase 2 · 6.4): available → occupied | isolation → cleaning → available, con maintenance aparte.
 * - `isolation` = ocupada con aislamiento; exige tipo (contacto, gotas, aéreo, protector).
 * - Coherencia verificada al confirmar la transacción (constraint triggers diferidos): una cama está occupied/isolation
 *   si y solo si tiene una asignación activa. Así no hay camas "libres" con paciente ni "ocupadas" vacías.
 * - Transiciones válidas en BD; historial de estados append-only con quién, cuándo y motivo.
 */
export class BedStateMachine20261115122000 implements MigrationInterface {
  name = 'BedStateMachine20261115122000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "beds"
        DROP CONSTRAINT "CHK_beds_status",
        ADD COLUMN "isolation_type" varchar(20),
        ADD COLUMN "status_reason" varchar(300),
        ADD COLUMN "status_changed_at" timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN "status_changed_by" uuid,
        ADD CONSTRAINT "fk_beds_status_changed_by" FOREIGN KEY ("status_changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT
    `)
    // Estado real de las camas existentes según sus asignaciones activas.
    await queryRunner.query(`
      UPDATE "beds" b SET "status" = 'occupied'
      WHERE EXISTS (SELECT 1 FROM "bed_assignments" a WHERE a."bed_id" = b."id" AND a."released_at" IS NULL)
    `)
    await queryRunner.query(`
      ALTER TABLE "beds"
        ADD CONSTRAINT "chk_beds_status" CHECK ("status" IN ('available', 'occupied', 'isolation', 'cleaning', 'maintenance')),
        ADD CONSTRAINT "chk_beds_isolation" CHECK (("status" = 'isolation') = ("isolation_type" IS NOT NULL)),
        ADD CONSTRAINT "chk_beds_isolation_type" CHECK ("isolation_type" IS NULL OR "isolation_type" IN ('contact', 'droplet', 'airborne', 'protective'))
    `)

    await queryRunner.query(`
      CREATE TABLE "bed_status_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "bed_id" uuid NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20) NOT NULL,
        "isolation_type" varchar(20),
        "reason" varchar(300),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_bed_status_history_bed" FOREIGN KEY ("bed_id") REFERENCES "beds" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_bed_status_history_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_bed_status_history_bed" ON "bed_status_history" ("bed_id", "changed_at")')
    await queryRunner.query('ALTER TABLE "bed_status_history" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "bed_status_history_tenant_isolation" ON "bed_status_history"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_bed_status_history_immutable" BEFORE UPDATE OR DELETE ON "bed_status_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    // Transiciones válidas.
    await queryRunner.query(`
      CREATE FUNCTION bed_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Beds cannot be deleted (set them to maintenance)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
             (OLD."status" = 'available'   AND NEW."status" IN ('occupied', 'isolation', 'maintenance'))
          OR (OLD."status" = 'occupied'    AND NEW."status" IN ('isolation', 'cleaning'))
          OR (OLD."status" = 'isolation'   AND NEW."status" IN ('occupied', 'cleaning'))
          OR (OLD."status" = 'cleaning'    AND NEW."status" IN ('available', 'maintenance'))
          OR (OLD."status" = 'maintenance' AND NEW."status" IN ('available'))
        ) THEN
          RAISE EXCEPTION 'Invalid bed transition from % to %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" OR NEW."isolation_type" IS DISTINCT FROM OLD."isolation_type" THEN
          NEW."status_changed_at" := clock_timestamp();
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_beds_status_guard" BEFORE UPDATE OR DELETE ON "beds" FOR EACH ROW EXECUTE FUNCTION bed_status_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION bed_status_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status" OR NEW."isolation_type" IS DISTINCT FROM OLD."isolation_type" THEN
          INSERT INTO "bed_status_history" ("tenant_id", "bed_id", "from_status", "to_status", "isolation_type", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."status" END, NEW."status",
                  NEW."isolation_type", NEW."status_reason", NEW."status_changed_by");
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query('CREATE TRIGGER "trg_beds_status_log" AFTER INSERT OR UPDATE ON "beds" FOR EACH ROW EXECUTE FUNCTION bed_status_log()')

    // Coherencia cama ↔ asignación, verificada al COMMIT (permite actualizar cama y asignación en cualquier orden).
    await queryRunner.query(`
      CREATE FUNCTION assert_bed_consistent(p_bed_id uuid) RETURNS void LANGUAGE plpgsql AS $$
      DECLARE
        bed_status text;
        has_patient boolean;
      BEGIN
        SELECT "status" INTO bed_status FROM "beds" WHERE "id" = p_bed_id;
        IF bed_status IS NULL THEN RETURN; END IF;
        SELECT EXISTS (SELECT 1 FROM "bed_assignments" WHERE "bed_id" = p_bed_id AND "released_at" IS NULL) INTO has_patient;
        IF has_patient AND bed_status NOT IN ('occupied', 'isolation') THEN
          RAISE EXCEPTION 'Bed % has a patient but its status is %', p_bed_id, bed_status USING ERRCODE = 'restrict_violation';
        END IF;
        IF NOT has_patient AND bed_status IN ('occupied', 'isolation') THEN
          RAISE EXCEPTION 'Bed % is % but has no active assignment', p_bed_id, bed_status USING ERRCODE = 'restrict_violation';
        END IF;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE FUNCTION bed_consistency_check() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_TABLE_NAME = 'beds' THEN
          PERFORM assert_bed_consistent(NEW."id");
        ELSE
          PERFORM assert_bed_consistent(NEW."bed_id");
          IF TG_OP = 'UPDATE' AND OLD."bed_id" IS DISTINCT FROM NEW."bed_id" THEN
            PERFORM assert_bed_consistent(OLD."bed_id");
          END IF;
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER "trg_beds_consistency" AFTER INSERT OR UPDATE ON "beds"
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bed_consistency_check()
    `)
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER "trg_bed_assignments_consistency" AFTER INSERT OR UPDATE ON "bed_assignments"
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION bed_consistency_check()
    `)

    await queryRunner.query(`
      INSERT INTO "bed_status_history" ("tenant_id", "bed_id", "from_status", "to_status", "reason")
      SELECT "tenant_id", "id", NULL, "status", 'Estado inicial (migración de estados de cama)' FROM "beds"
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "bed_status_history" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "bed_status_history" FROM hospital_app;
          REVOKE DELETE ON "beds", "bed_assignments" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_bed_assignments_consistency" ON "bed_assignments"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_beds_consistency" ON "beds"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_beds_status_log" ON "beds"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_beds_status_guard" ON "beds"')
    await queryRunner.query('DROP FUNCTION IF EXISTS bed_consistency_check()')
    await queryRunner.query('DROP FUNCTION IF EXISTS assert_bed_consistent(uuid)')
    await queryRunner.query('DROP FUNCTION IF EXISTS bed_status_log()')
    await queryRunner.query('DROP FUNCTION IF EXISTS bed_status_guard()')
    await queryRunner.query('DROP TABLE IF EXISTS "bed_status_history"')
    await queryRunner.query(`UPDATE "beds" SET "status" = 'available' WHERE "status" IN ('occupied', 'isolation', 'cleaning')`)
    await queryRunner.query(`
      ALTER TABLE "beds"
        DROP CONSTRAINT IF EXISTS "chk_beds_isolation_type", DROP CONSTRAINT IF EXISTS "chk_beds_isolation", DROP CONSTRAINT IF EXISTS "chk_beds_status",
        DROP CONSTRAINT IF EXISTS "fk_beds_status_changed_by",
        DROP COLUMN "status_changed_by", DROP COLUMN "status_changed_at", DROP COLUMN "status_reason", DROP COLUMN "isolation_type",
        ADD CONSTRAINT "CHK_beds_status" CHECK ("status" IN ('available', 'maintenance'))
    `)
  }
}
