import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/** Tablas con columna tenant_id aisladas por RLS. */
const TENANT_TABLES = ['follow_up_plans', 'follow_up_tasks']

const PERMISSIONS: Array<[string, string]> = [
  ['followup:read', 'Leer planes, tareas de seguimiento y línea de tiempo del paciente'],
  ['followup:write', 'Crear y gestionar planes y tareas de seguimiento']
]

export class CreatePatientFollowUp20261114105000 implements MigrationInterface {
  name = 'CreatePatientFollowUp20261114105000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Planes de seguimiento ──────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "follow_up_plans" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid,
        "patient_id" uuid NOT NULL,
        "encounter_id" uuid,
        "category" varchar(30) NOT NULL,
        "title" varchar(200) NOT NULL,
        "goal" text NOT NULL,
        "diagnosis_code" varchar(10),
        "diagnosis_description" varchar(255),
        "responsible_user_id" uuid NOT NULL,
        "start_date" date NOT NULL,
        "expected_end_date" date,
        "status" varchar(20) NOT NULL DEFAULT 'activo',
        "status_reason" varchar(500),
        "closed_at" timestamptz,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_follow_up_plans_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_plans_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_plans_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_plans_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_plans_responsible" FOREIGN KEY ("responsible_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_plans_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_follow_up_plans_category" CHECK ("category" IN ('hipertension','diabetes','post_operatorio','gestante','cronico','salud_mental','nutricion','otro')),
        CONSTRAINT "chk_follow_up_plans_status" CHECK ("status" IN ('activo','en_pausa','completado','cancelado')),
        CONSTRAINT "chk_follow_up_plans_dates" CHECK ("expected_end_date" IS NULL OR "expected_end_date" >= "start_date"),
        CONSTRAINT "chk_follow_up_plans_closed" CHECK (("status" IN ('completado','cancelado')) = ("closed_at" IS NOT NULL))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_follow_up_plans_patient" ON "follow_up_plans" ("tenant_id", "patient_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_follow_up_plans_responsible" ON "follow_up_plans" ("tenant_id", "responsible_user_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_follow_up_plans_facility" ON "follow_up_plans" ("tenant_id", "facility_id", "status")')

    // ── Tareas / hitos ─────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "follow_up_tasks" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "plan_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "task_type" varchar(30) NOT NULL,
        "title" varchar(200) NOT NULL,
        "description" varchar(2000),
        "due_date" date NOT NULL,
        "assigned_to" uuid NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pendiente',
        "result" text,
        "completed_at" timestamptz,
        "completed_by" uuid,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_follow_up_tasks_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_tasks_plan" FOREIGN KEY ("plan_id") REFERENCES "follow_up_plans" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_tasks_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_tasks_assigned_to" FOREIGN KEY ("assigned_to") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_tasks_completed_by" FOREIGN KEY ("completed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_follow_up_tasks_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_follow_up_tasks_type" CHECK ("task_type" IN ('control','laboratorio','llamada','educacion','medicacion','visita_domiciliaria','otro')),
        CONSTRAINT "chk_follow_up_tasks_status" CHECK ("status" IN ('pendiente','realizada','omitida')),
        CONSTRAINT "chk_follow_up_tasks_completion" CHECK (
          ("status" = 'pendiente' AND "completed_at" IS NULL AND "completed_by" IS NULL)
          OR ("status" <> 'pendiente' AND "completed_at" IS NOT NULL AND "completed_by" IS NOT NULL)
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_follow_up_tasks_assignee_due" ON "follow_up_tasks" ("tenant_id", "assigned_to", "status", "due_date")')
    await queryRunner.query('CREATE INDEX "idx_follow_up_tasks_plan" ON "follow_up_tasks" ("plan_id", "due_date")')
    await queryRunner.query('CREATE INDEX "idx_follow_up_tasks_patient" ON "follow_up_tasks" ("tenant_id", "patient_id", "due_date")')
    await queryRunner.query(`CREATE INDEX "idx_follow_up_tasks_open_due" ON "follow_up_tasks" ("tenant_id", "due_date") WHERE "status" = 'pendiente'`)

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
          GRANT SELECT, INSERT, UPDATE ON "follow_up_plans" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "follow_up_tasks" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      PERMISSIONS.map(([code]) => code)
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [PERMISSIONS.map(([code]) => code)])

    for (const table of [...TENANT_TABLES].reverse()) {
      await queryRunner.query(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}"`)
    }
    await queryRunner.query('DROP TABLE IF EXISTS "follow_up_tasks"')
    await queryRunner.query('DROP TABLE IF EXISTS "follow_up_plans"')
  }
}
