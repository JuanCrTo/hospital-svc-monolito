import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['employees', 'employee_novelties']

const PERMISSIONS: Array<[string, string]> = [
  ['employee:read', 'Leer fichas de empleados'],
  ['employee:write', 'Crear y modificar fichas de empleados, registrar novedades y ver salarios']
]

export class CreateEmployees20261114120000 implements MigrationInterface {
  name = 'CreateEmployees20261114120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Fichas de empleado ─────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "employees" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "user_id" uuid,
        "employee_code" varchar(20) NOT NULL,
        "document_type" varchar(5) NOT NULL,
        "document_number" varchar(30) NOT NULL,
        "first_name" varchar(120) NOT NULL,
        "last_name" varchar(120) NOT NULL,
        "birth_date" date,
        "sex" varchar(1),
        "phone" varchar(30),
        "personal_email" varchar(320),
        "address" varchar(300),
        "emergency_contact_name" varchar(200),
        "emergency_contact_phone" varchar(30),
        "emergency_contact_relationship" varchar(60),
        "position_title" varchar(160) NOT NULL,
        "position_code" varchar(60),
        "department_id" uuid,
        "primary_facility_id" uuid,
        "contract_type" varchar(30) NOT NULL,
        "hire_date" date NOT NULL,
        "termination_date" date,
        "termination_reason" varchar(500),
        "work_schedule" varchar(20) NOT NULL,
        "base_salary" numeric(14,2),
        "status" varchar(20) NOT NULL DEFAULT 'activo',
        "profession" varchar(120),
        "professional_license_number" varchar(60),
        "professional_license_expires_at" date,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_employees_tenant_document" UNIQUE ("tenant_id", "document_type", "document_number"),
        CONSTRAINT "uq_employees_tenant_code" UNIQUE ("tenant_id", "employee_code"),
        CONSTRAINT "fk_employees_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employees_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employees_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employees_facility" FOREIGN KEY ("primary_facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employees_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_employees_document_type" CHECK ("document_type" IN ('CC','CE','PA','PEP','PPT','TI','NIT')),
        CONSTRAINT "chk_employees_sex" CHECK ("sex" IS NULL OR "sex" IN ('M','F','I')),
        CONSTRAINT "chk_employees_contract_type" CHECK ("contract_type" IN ('termino_indefinido','termino_fijo','prestacion_servicios','aprendiz_sena','temporal')),
        CONSTRAINT "chk_employees_work_schedule" CHECK ("work_schedule" IN ('tiempo_completo','medio_tiempo','por_horas')),
        CONSTRAINT "chk_employees_status" CHECK ("status" IN ('activo','en_licencia','vacaciones','suspendido','retirado')),
        CONSTRAINT "chk_employees_salary" CHECK ("base_salary" IS NULL OR "base_salary" >= 0),
        CONSTRAINT "chk_employees_termination" CHECK ("termination_date" IS NULL OR "termination_date" >= "hire_date"),
        CONSTRAINT "chk_employees_retired" CHECK ("status" <> 'retirado' OR "termination_date" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE UNIQUE INDEX "uq_employees_tenant_user" ON "employees" ("tenant_id", "user_id") WHERE "user_id" IS NOT NULL')
    await queryRunner.query('CREATE INDEX "idx_employees_tenant_status" ON "employees" ("tenant_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_employees_department" ON "employees" ("department_id")')
    await queryRunner.query('CREATE INDEX "idx_employees_facility" ON "employees" ("primary_facility_id")')
    await queryRunner.query(
      'CREATE INDEX "idx_employees_license_expiry" ON "employees" ("tenant_id", "professional_license_expires_at") WHERE "professional_license_expires_at" IS NOT NULL'
    )

    // ── Novedades laborales (append-only) ──────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "employee_novelties" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "type" varchar(30) NOT NULL,
        "leave_type" varchar(20),
        "start_date" date,
        "end_date" date,
        "previous_status" varchar(20) NOT NULL,
        "new_status" varchar(20) NOT NULL,
        "previous_value" jsonb,
        "new_value" jsonb,
        "reason" varchar(1000),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_employee_novelties_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employee_novelties_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employee_novelties_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_employee_novelties_type" CHECK ("type" IN ('cambio_cargo','cambio_departamento','cambio_sede','cambio_salario','licencia','vacaciones','suspension','reintegro','retiro')),
        CONSTRAINT "chk_employee_novelties_leave_type" CHECK (
          ("type" = 'licencia' AND "leave_type" IN ('maternidad','paternidad','incapacidad','no_remunerada'))
          OR ("type" <> 'licencia' AND "leave_type" IS NULL)
        ),
        CONSTRAINT "chk_employee_novelties_previous_status" CHECK ("previous_status" IN ('activo','en_licencia','vacaciones','suspendido','retirado')),
        CONSTRAINT "chk_employee_novelties_new_status" CHECK ("new_status" IN ('activo','en_licencia','vacaciones','suspendido','retirado')),
        CONSTRAINT "chk_employee_novelties_period" CHECK ("end_date" IS NULL OR "start_date" IS NULL OR "end_date" >= "start_date")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_employee_novelties_employee" ON "employee_novelties" ("employee_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_employee_novelties_tenant_type" ON "employee_novelties" ("tenant_id", "type", "start_date")')
    await queryRunner.query(
      'CREATE TRIGGER "trg_employee_novelties_immutable" BEFORE UPDATE OR DELETE ON "employee_novelties" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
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
          GRANT SELECT, INSERT, UPDATE ON "employees" TO hospital_app;
          GRANT SELECT, INSERT ON "employee_novelties" TO hospital_app;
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
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'employee'`)
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_employee_novelties_immutable" ON "employee_novelties"')
    await queryRunner.query('DROP TABLE IF EXISTS "employee_novelties"')
    await queryRunner.query('DROP TABLE IF EXISTS "employees"')
  }
}
