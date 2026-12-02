import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TABLE = 'patient_backgrounds'

const PERMISSIONS: Array<[string, string]> = [
  ['background:read', 'Leer antecedentes clínicos del paciente'],
  ['background:write', 'Registrar, actualizar y anular antecedentes clínicos']
]

export class CreateClinicalBackground20261114100000 implements MigrationInterface {
  name = 'CreateClinicalBackground20261114100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Antecedentes clínicos ──────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "${TABLE}" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "encounter_id" uuid,
        "type" varchar(30) NOT NULL,
        "description" varchar(2000) NOT NULL,
        "cie10_code" varchar(10),
        "onset_date" date,
        "onset_age" smallint,
        "status" varchar(20) NOT NULL DEFAULT 'activo',
        "relationship" varchar(30),
        "substance" varchar(30),
        "frequency" varchar(100),
        "quantity" varchar(100),
        "obstetric_data" jsonb,
        "notes" varchar(2000),
        "recorded_by" uuid NOT NULL,
        "voided_at" timestamptz,
        "voided_by" uuid,
        "void_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_patient_backgrounds_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_backgrounds_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_backgrounds_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_backgrounds_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_backgrounds_voided_by" FOREIGN KEY ("voided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_patient_backgrounds_type" CHECK ("type" IN ('patologico','quirurgico','traumatico','farmacologico','toxico','gineco_obstetrico','familiar','transfusional','inmunologico','psicosocial','otro')),
        CONSTRAINT "chk_patient_backgrounds_status" CHECK ("status" IN ('activo','resuelto','inactivo')),
        CONSTRAINT "chk_patient_backgrounds_relationship" CHECK (
          ("type" = 'familiar' AND "relationship" IN ('padre','madre','hermano','hijo','abuelo_paterno','abuela_paterna','abuelo_materno','abuela_materna','tio','primo','otro'))
          OR ("type" <> 'familiar' AND "relationship" IS NULL)
        ),
        CONSTRAINT "chk_patient_backgrounds_substance" CHECK (
          ("type" = 'toxico' AND "substance" IN ('tabaco','alcohol','sustancias_psicoactivas','exposicion_ocupacional','otro'))
          OR ("type" <> 'toxico' AND "substance" IS NULL AND "frequency" IS NULL AND "quantity" IS NULL)
        ),
        CONSTRAINT "chk_patient_backgrounds_obstetric" CHECK ("obstetric_data" IS NULL OR "type" = 'gineco_obstetrico'),
        CONSTRAINT "chk_patient_backgrounds_onset_age" CHECK ("onset_age" IS NULL OR "onset_age" BETWEEN 0 AND 130),
        CONSTRAINT "chk_patient_backgrounds_void" CHECK (
          ("voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
          OR ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
        )
      )
    `)
    await queryRunner.query(`CREATE INDEX "idx_patient_backgrounds_patient" ON "${TABLE}" ("tenant_id", "patient_id", "type")`)
    await queryRunner.query(`CREATE INDEX "idx_patient_backgrounds_encounter" ON "${TABLE}" ("encounter_id")`)

    // ── RLS por tenant ─────────────────────────────────────────────────────
    await queryRunner.query(`ALTER TABLE "${TABLE}" ENABLE ROW LEVEL SECURITY`)
    await queryRunner.query(`
      CREATE POLICY "${TABLE}_tenant_isolation" ON "${TABLE}"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
      WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants al rol de la aplicación (sin DELETE: anulación lógica) ──────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "${TABLE}" TO hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      PERMISSIONS.map(([code]) => code)
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [PERMISSIONS.map(([code]) => code)])
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`)
  }
}
