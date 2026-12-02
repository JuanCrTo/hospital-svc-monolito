import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['referrals', 'referral_counter_references']

const PERMISSIONS: Array<[string, string]> = [
  ['referral:read', 'Leer remisiones y contrarreferencias'],
  ['referral:write', 'Crear, enviar y gestionar remisiones y contrarreferencias']
]

/** Remisiones (referencia y contrarreferencia). */
export class CreateReferrals20261114102000 implements MigrationInterface {
  name = 'CreateReferrals20261114102000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "referrals" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "encounter_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "type" varchar(10) NOT NULL,
        "priority" varchar(15) NOT NULL DEFAULT 'rutinaria',
        "status" varchar(15) NOT NULL DEFAULT 'borrador',
        "reason" varchar(1000) NOT NULL,
        "clinical_summary" text NOT NULL,
        "diagnosis_code" varchar(10) NOT NULL,
        "diagnosis_description" varchar(255),
        "requested_service" varchar(200) NOT NULL,
        "target_specialty_id" uuid,
        "target_facility_id" uuid,
        "external_institution_name" varchar(200),
        "external_reps_code" varchar(20),
        "external_city" varchar(120),
        "referred_by" uuid NOT NULL,
        "sent_at" timestamptz,
        "accepted_at" timestamptz,
        "rejected_at" timestamptz,
        "decided_by" uuid,
        "decision_notes" varchar(1000),
        "rejection_reason" varchar(1000),
        "attended_at" timestamptz,
        "closed_at" timestamptz,
        "cancelled_at" timestamptz,
        "cancellation_reason" varchar(1000),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_referrals_tenant_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_referrals_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_target_specialty" FOREIGN KEY ("target_specialty_id") REFERENCES "specialties" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_target_facility" FOREIGN KEY ("target_facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_referred_by" FOREIGN KEY ("referred_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_decided_by" FOREIGN KEY ("decided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referrals_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_referrals_type" CHECK ("type" IN ('interna','externa')),
        CONSTRAINT "chk_referrals_priority" CHECK ("priority" IN ('rutinaria','prioritaria','urgente','vital')),
        CONSTRAINT "chk_referrals_status" CHECK ("status" IN ('borrador','enviada','aceptada','rechazada','atendida','cerrada','cancelada')),
        CONSTRAINT "chk_referrals_diagnosis_code" CHECK ("diagnosis_code" ~ '^[A-Z][0-9]{2}[0-9A-Z]{0,2}$'),
        CONSTRAINT "chk_referrals_destination" CHECK (
          ("type" = 'interna' AND ("target_specialty_id" IS NOT NULL OR "target_facility_id" IS NOT NULL) AND "external_institution_name" IS NULL)
          OR ("type" = 'externa' AND "external_institution_name" IS NOT NULL AND "target_specialty_id" IS NULL AND "target_facility_id" IS NULL)
        ),
        CONSTRAINT "chk_referrals_rejection" CHECK ("status" <> 'rechazada' OR ("rejection_reason" IS NOT NULL AND "rejected_at" IS NOT NULL)),
        CONSTRAINT "chk_referrals_sent" CHECK ("status" = 'borrador' OR "status" = 'cancelada' OR "sent_at" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_referrals_patient" ON "referrals" ("tenant_id", "patient_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_referrals_status" ON "referrals" ("tenant_id", "status", "priority")')
    await queryRunner.query('CREATE INDEX "idx_referrals_encounter" ON "referrals" ("encounter_id")')
    await queryRunner.query('CREATE INDEX "idx_referrals_facility" ON "referrals" ("tenant_id", "facility_id", "created_at")')
    await queryRunner.query(
      'CREATE INDEX "idx_referrals_target_facility" ON "referrals" ("tenant_id", "target_facility_id", "created_at") WHERE "target_facility_id" IS NOT NULL'
    )

    await queryRunner.query(`
      CREATE TABLE "referral_counter_references" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "referral_id" uuid NOT NULL,
        "findings" text NOT NULL,
        "conduct" text NOT NULL,
        "recommendations" text,
        "responded_at" timestamptz NOT NULL,
        "professional_name" varchar(200) NOT NULL,
        "professional_registration" varchar(40),
        "recorded_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_referral_counter_references_referral" UNIQUE ("referral_id"),
        CONSTRAINT "fk_referral_counter_references_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referral_counter_references_referral" FOREIGN KEY ("referral_id") REFERENCES "referrals" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_referral_counter_references_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_referral_counter_references_tenant" ON "referral_counter_references" ("tenant_id")')

    // ── RLS por tenant ─────────────────────────────────────────────────────
    for (const table of TENANT_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "referrals" TO hospital_app;
          GRANT SELECT, INSERT ON "referral_counter_references" TO hospital_app;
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

    for (const table of [...TENANT_TABLES].reverse()) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
    }
    await queryRunner.query('DROP TABLE IF EXISTS "referral_counter_references"')
    await queryRunner.query('DROP TABLE IF EXISTS "referrals"')
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'referral'`)
  }
}
