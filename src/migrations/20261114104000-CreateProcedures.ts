import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/** Tablas del módulo aisladas por RLS. */
const TENANT_TABLES = ['procedures', 'procedure_addenda']

const PERMISSIONS: Array<[string, string]> = [
  ['procedure:read', 'Leer procedimientos clínicos'],
  ['procedure:write', 'Solicitar, programar, realizar y cancelar procedimientos']
]

export class CreateProcedures20261114104000 implements MigrationInterface {
  name = 'CreateProcedures20261114104000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Procedimientos ─────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "procedures" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "encounter_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "requested_by" uuid NOT NULL,
        "cups_code" varchar(20) NOT NULL,
        "name" varchar(255) NOT NULL,
        "procedure_type" varchar(30) NOT NULL,
        "laterality" varchar(15) NOT NULL DEFAULT 'no_aplica',
        "anatomic_site" varchar(200),
        "priority" varchar(15) NOT NULL DEFAULT 'rutinaria',
        "indication" text NOT NULL,
        "diagnosis_code" varchar(10),
        "diagnosis_description" varchar(255),
        "requires_consent" boolean NOT NULL DEFAULT true,
        "status" varchar(15) NOT NULL DEFAULT 'solicitado',
        "requested_at" timestamptz NOT NULL,
        "scheduled_at" timestamptz,
        "location" varchar(120),
        "responsible_professional_id" uuid,
        "scheduled_by" uuid,
        "consent_signed" boolean NOT NULL DEFAULT false,
        "consent_signed_by" varchar(200),
        "consent_signer_relationship" varchar(60),
        "consent_signed_at" timestamptz,
        "consent_document_id" uuid,
        "consent_recorded_by" uuid,
        "started_at" timestamptz,
        "ended_at" timestamptz,
        "performed_by" uuid,
        "assistants" varchar(500),
        "anesthesia_type" varchar(15),
        "technique" text,
        "findings" text,
        "complications" text,
        "pathology_samples_sent" boolean,
        "suspended_at" timestamptz,
        "suspension_reason" varchar(500),
        "cancelled_at" timestamptz,
        "cancelled_by" uuid,
        "cancel_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_procedures_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_responsible" FOREIGN KEY ("responsible_professional_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_scheduled_by" FOREIGN KEY ("scheduled_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_consent_document" FOREIGN KEY ("consent_document_id") REFERENCES "patient_documents" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_consent_recorded_by" FOREIGN KEY ("consent_recorded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_performed_by" FOREIGN KEY ("performed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedures_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_procedures_type" CHECK ("procedure_type" IN ('menor','diagnostico','terapeutico','quirurgico_ambulatorio')),
        CONSTRAINT "chk_procedures_laterality" CHECK ("laterality" IN ('no_aplica','derecha','izquierda','bilateral')),
        CONSTRAINT "chk_procedures_priority" CHECK ("priority" IN ('rutinaria','prioritaria','urgente')),
        CONSTRAINT "chk_procedures_status" CHECK ("status" IN ('solicitado','programado','en_curso','realizado','cancelado','suspendido')),
        CONSTRAINT "chk_procedures_anesthesia" CHECK ("anesthesia_type" IS NULL OR "anesthesia_type" IN ('ninguna','local','sedacion','regional','general')),
        CONSTRAINT "chk_procedures_scheduled" CHECK ("status" NOT IN ('programado','en_curso','realizado') OR ("scheduled_at" IS NOT NULL AND "responsible_professional_id" IS NOT NULL)),
        CONSTRAINT "chk_procedures_started" CHECK ("status" NOT IN ('en_curso','realizado') OR ("started_at" IS NOT NULL AND "performed_by" IS NOT NULL)),
        CONSTRAINT "chk_procedures_consent" CHECK ("status" NOT IN ('en_curso','realizado') OR NOT "requires_consent" OR "consent_signed"),
        CONSTRAINT "chk_procedures_performed" CHECK ("status" <> 'realizado' OR ("ended_at" IS NOT NULL AND "findings" IS NOT NULL AND "ended_at" >= "started_at")),
        CONSTRAINT "chk_procedures_cancelled" CHECK ("status" <> 'cancelado' OR ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_procedures_tenant_facility_status" ON "procedures" ("tenant_id", "facility_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_procedures_patient_requested" ON "procedures" ("patient_id", "requested_at")')
    await queryRunner.query('CREATE INDEX "idx_procedures_facility_scheduled" ON "procedures" ("facility_id", "scheduled_at")')
    await queryRunner.query('CREATE INDEX "idx_procedures_encounter" ON "procedures" ("encounter_id")')
    await queryRunner.query('CREATE INDEX "idx_procedures_responsible" ON "procedures" ("responsible_professional_id", "scheduled_at")')

    // ── Adendas (solo inserción) ───────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "procedure_addenda" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "procedure_id" uuid NOT NULL,
        "author_id" uuid NOT NULL,
        "content" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_procedure_addenda_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedure_addenda_procedure" FOREIGN KEY ("procedure_id") REFERENCES "procedures" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_procedure_addenda_author" FOREIGN KEY ("author_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_procedure_addenda_content" CHECK (length(trim("content")) > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_procedure_addenda_procedure" ON "procedure_addenda" ("procedure_id", "created_at")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_procedure_addenda_immutable" BEFORE UPDATE OR DELETE ON "procedure_addenda" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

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
          GRANT SELECT, INSERT, UPDATE ON "procedures" TO hospital_app;
          GRANT SELECT, INSERT ON "procedure_addenda" TO hospital_app;
        END IF;
      END $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_procedure_addenda_immutable" ON "procedure_addenda"')
    for (const table of ['procedure_addenda', 'procedures']) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
  }
}
