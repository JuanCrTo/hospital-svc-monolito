import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['allergy:read', 'Leer alergias e intolerancias del paciente'],
  ['allergy:write', 'Registrar y modificar alergias e intolerancias del paciente']
]

export class CreateAllergies20261114101000 implements MigrationInterface {
  name = 'CreateAllergies20261114101000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Alergias e intolerancias ───────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "patient_allergies" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "encounter_id" uuid,
        "medication_id" uuid,
        "no_known_allergies" boolean NOT NULL DEFAULT false,
        "type" varchar(20) NOT NULL,
        "category" varchar(20) NOT NULL,
        "substance" varchar(255) NOT NULL,
        "criticality" varchar(20) NOT NULL DEFAULT 'unable-to-assess',
        "reaction_severity" varchar(20),
        "manifestations" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "clinical_status" varchar(20) NOT NULL DEFAULT 'active',
        "verification_status" varchar(20) NOT NULL DEFAULT 'unconfirmed',
        "onset_date" date,
        "notes" varchar(2000),
        "recorded_by" uuid NOT NULL,
        "recorded_at" timestamptz NOT NULL DEFAULT now(),
        "updated_by" uuid,
        "error_reason" varchar(500),
        "entered_in_error_at" timestamptz,
        "entered_in_error_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_patient_allergies_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_medication" FOREIGN KEY ("medication_id") REFERENCES "medications" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_allergies_error_by" FOREIGN KEY ("entered_in_error_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_patient_allergies_type" CHECK ("type" IN ('allergy','intolerance')),
        CONSTRAINT "chk_patient_allergies_category" CHECK ("category" IN ('medication','food','environment','biologic','other')),
        CONSTRAINT "chk_patient_allergies_criticality" CHECK ("criticality" IN ('low','high','unable-to-assess')),
        CONSTRAINT "chk_patient_allergies_severity" CHECK ("reaction_severity" IS NULL OR "reaction_severity" IN ('mild','moderate','severe','anaphylaxis')),
        CONSTRAINT "chk_patient_allergies_clinical_status" CHECK ("clinical_status" IN ('active','inactive','resolved')),
        CONSTRAINT "chk_patient_allergies_verification" CHECK ("verification_status" IN ('unconfirmed','confirmed','refuted','entered-in-error')),
        CONSTRAINT "chk_patient_allergies_manifestations" CHECK (jsonb_typeof("manifestations") = 'array'),
        CONSTRAINT "chk_patient_allergies_substance" CHECK (length(btrim("substance")) > 0),
        CONSTRAINT "chk_patient_allergies_medication_category" CHECK ("medication_id" IS NULL OR "category" = 'medication'),
        CONSTRAINT "chk_patient_allergies_nka" CHECK (NOT "no_known_allergies" OR ("medication_id" IS NULL AND "reaction_severity" IS NULL)),
        CONSTRAINT "chk_patient_allergies_error" CHECK (
          ("verification_status" = 'entered-in-error') = ("entered_in_error_at" IS NOT NULL AND "error_reason" IS NOT NULL)
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_patient_allergies_patient" ON "patient_allergies" ("tenant_id", "patient_id", "clinical_status")')
    await queryRunner.query(
      'CREATE INDEX "idx_patient_allergies_medication" ON "patient_allergies" ("tenant_id", "medication_id") WHERE "medication_id" IS NOT NULL'
    )
    await queryRunner.query('CREATE INDEX "idx_patient_allergies_encounter" ON "patient_allergies" ("encounter_id") WHERE "encounter_id" IS NOT NULL')
    // Un solo "Sin alergias conocidas" activo por paciente.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_patient_allergies_active_nka" ON "patient_allergies" ("patient_id")
      WHERE "no_known_allergies" = true AND "clinical_status" = 'active' AND "verification_status" <> 'entered-in-error'
    `)

    // ── RLS por tenant ─────────────────────────────────────────────────────
    await queryRunner.query('ALTER TABLE "patient_allergies" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "patient_allergies_tenant_isolation" ON "patient_allergies"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
      WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (sin DELETE: nunca borrado físico) ─
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "patient_allergies" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query('DROP POLICY IF EXISTS "patient_allergies_tenant_isolation" ON "patient_allergies"')
    await queryRunner.query('DROP TABLE IF EXISTS "patient_allergies"')
  }
}
