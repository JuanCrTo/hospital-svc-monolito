import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['emergency_visits', 'emergency_triages']

const PERMISSIONS: Array<[string, string]> = [
  ['emergency:read', 'Leer visitas, tablero e indicadores de urgencias'],
  ['emergency:write', 'Registrar llegadas, atención y egresos de urgencias'],
  ['triage:write', 'Clasificar triage en urgencias']
]

export class CreateEmergencyCare20261114103000 implements MigrationInterface {
  name = 'CreateEmergencyCare20261114103000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Visitas de urgencias ───────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "emergency_visits" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "encounter_id" uuid,
        "status" varchar(30) NOT NULL DEFAULT 'en_espera_triage',
        "arrival_at" timestamptz NOT NULL,
        "arrival_mode" varchar(20) NOT NULL,
        "chief_complaint" varchar(1000) NOT NULL,
        "companion_name" varchar(200),
        "companion_relationship" varchar(60),
        "companion_phone" varchar(30),
        "triage_level" smallint,
        "first_triaged_at" timestamptz,
        "last_triaged_at" timestamptz,
        "attention_started_at" timestamptz,
        "attention_triage_level" smallint,
        "attention_wait_minutes" integer,
        "attention_within_target" boolean,
        "attending_user_id" uuid,
        "disposition" varchar(30),
        "disposition_at" timestamptz,
        "disposition_notes" varchar(2000),
        "disposition_by" uuid,
        "observation_started_at" timestamptz,
        "cancel_reason" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_emergency_visits_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_attending" FOREIGN KEY ("attending_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_disposition_by" FOREIGN KEY ("disposition_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_visits_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_emergency_visits_status" CHECK ("status" IN ('en_espera_triage','en_espera_atencion','en_atencion','en_observacion','egresado','cancelado')),
        CONSTRAINT "chk_emergency_visits_arrival_mode" CHECK ("arrival_mode" IN ('propios_medios','ambulancia','remitido','policia','otro')),
        CONSTRAINT "chk_emergency_visits_disposition" CHECK ("disposition" IS NULL OR "disposition" IN ('alta','hospitalizacion','remision','salida_voluntaria','fuga','fallecimiento')),
        CONSTRAINT "chk_emergency_visits_triage_level" CHECK ("triage_level" IS NULL OR "triage_level" BETWEEN 1 AND 5),
        CONSTRAINT "chk_emergency_visits_attention_level" CHECK ("attention_triage_level" IS NULL OR "attention_triage_level" BETWEEN 1 AND 5),
        CONSTRAINT "chk_emergency_visits_wait" CHECK ("attention_wait_minutes" IS NULL OR "attention_wait_minutes" >= 0),
        CONSTRAINT "chk_emergency_visits_triage_order" CHECK ("first_triaged_at" IS NULL OR ("first_triaged_at" >= "arrival_at" AND "last_triaged_at" >= "first_triaged_at")),
        CONSTRAINT "chk_emergency_visits_triaged" CHECK ("status" NOT IN ('en_espera_atencion','en_atencion','en_observacion') OR "triage_level" IS NOT NULL),
        CONSTRAINT "chk_emergency_visits_discharged" CHECK ("status" <> 'egresado' OR ("disposition" IS NOT NULL AND "disposition_at" IS NOT NULL)),
        CONSTRAINT "chk_emergency_visits_cancelled" CHECK ("status" <> 'cancelado' OR "cancel_reason" IS NOT NULL)
      )
    `)
    // Un paciente no puede tener dos visitas abiertas en la misma sede
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_emergency_visits_open_patient" ON "emergency_visits" ("tenant_id", "facility_id", "patient_id")
      WHERE "status" IN ('en_espera_triage','en_espera_atencion','en_atencion','en_observacion')
    `)
    // Tablero: visitas abiertas de la sede por nivel y llegada
    await queryRunner.query(`
      CREATE INDEX "idx_emergency_visits_board" ON "emergency_visits" ("tenant_id", "facility_id", "status", "triage_level", "arrival_at")
      WHERE "status" IN ('en_espera_triage','en_espera_atencion','en_atencion','en_observacion')
    `)
    await queryRunner.query('CREATE INDEX "idx_emergency_visits_arrival" ON "emergency_visits" ("tenant_id", "facility_id", "arrival_at")')
    await queryRunner.query('CREATE INDEX "idx_emergency_visits_patient" ON "emergency_visits" ("patient_id", "arrival_at")')
    await queryRunner.query('CREATE INDEX "idx_emergency_visits_encounter" ON "emergency_visits" ("encounter_id") WHERE "encounter_id" IS NOT NULL')

    // ── Historial de triage (solo inserción) ───────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "emergency_triages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "level" smallint NOT NULL,
        "systolic" smallint,
        "diastolic" smallint,
        "heart_rate" smallint,
        "respiratory_rate" smallint,
        "temperature" numeric(4,1),
        "oxygen_saturation" smallint,
        "glasgow" smallint,
        "pain_score" smallint,
        "notes" varchar(2000),
        "classified_by" uuid NOT NULL,
        "classified_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_emergency_triages_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_emergency_triages_visit" FOREIGN KEY ("visit_id") REFERENCES "emergency_visits" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_emergency_triages_classified_by" FOREIGN KEY ("classified_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_emergency_triages_level" CHECK ("level" BETWEEN 1 AND 5),
        CONSTRAINT "chk_emergency_triages_systolic" CHECK ("systolic" IS NULL OR "systolic" BETWEEN 40 AND 300),
        CONSTRAINT "chk_emergency_triages_diastolic" CHECK ("diastolic" IS NULL OR "diastolic" BETWEEN 20 AND 200),
        CONSTRAINT "chk_emergency_triages_pressure" CHECK ("systolic" IS NULL OR "diastolic" IS NULL OR "diastolic" < "systolic"),
        CONSTRAINT "chk_emergency_triages_heart_rate" CHECK ("heart_rate" IS NULL OR "heart_rate" BETWEEN 20 AND 250),
        CONSTRAINT "chk_emergency_triages_respiratory_rate" CHECK ("respiratory_rate" IS NULL OR "respiratory_rate" BETWEEN 4 AND 80),
        CONSTRAINT "chk_emergency_triages_temperature" CHECK ("temperature" IS NULL OR "temperature" BETWEEN 30 AND 45),
        CONSTRAINT "chk_emergency_triages_saturation" CHECK ("oxygen_saturation" IS NULL OR "oxygen_saturation" BETWEEN 50 AND 100),
        CONSTRAINT "chk_emergency_triages_glasgow" CHECK ("glasgow" IS NULL OR "glasgow" BETWEEN 3 AND 15),
        CONSTRAINT "chk_emergency_triages_pain" CHECK ("pain_score" IS NULL OR "pain_score" BETWEEN 0 AND 10)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_emergency_triages_visit" ON "emergency_triages" ("visit_id", "classified_at")')
    await queryRunner.query('CREATE INDEX "idx_emergency_triages_tenant" ON "emergency_triages" ("tenant_id", "classified_at")')

    // Historial inmutable: el re-triage agrega filas (función creada en CreatePatientPortal)
    await queryRunner.query(
      'CREATE TRIGGER "trg_emergency_triages_immutable" BEFORE UPDATE OR DELETE ON "emergency_triages" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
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
          GRANT SELECT, INSERT, UPDATE ON "emergency_visits" TO hospital_app;
          GRANT SELECT, INSERT ON "emergency_triages" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      PERMISSIONS.map(([code]) => code)
    ])
    await queryRunner.query('DELETE FROM "permissions" WHERE "code" = ANY($1)', [PERMISSIONS.map(([code]) => code)])
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_emergency_triages_immutable" ON "emergency_triages"')
    for (const table of [...TENANT_TABLES].reverse()) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
    }
    await queryRunner.query('DROP TABLE IF EXISTS "emergency_triages"')
    await queryRunner.query('DROP TABLE IF EXISTS "emergency_visits"')
  }
}
