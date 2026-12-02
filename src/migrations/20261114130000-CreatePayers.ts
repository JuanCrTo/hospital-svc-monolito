import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['payer:read', 'Leer pagadores (EPS/aseguradoras)'],
  ['payer:write', 'Crear y modificar pagadores (EPS/aseguradoras)']
]

/** Maestro de pagadores (EPS/aseguradoras) y vínculo con coberturas de pacientes. */
export class CreatePayers20261114130000 implements MigrationInterface {
  name = 'CreatePayers20261114130000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "payers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(20) NOT NULL,
        "nit" varchar(20) NOT NULL,
        "name" varchar(200) NOT NULL,
        "type" varchar(30) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "verification_digit" varchar(1),
        "regime" varchar(20),
        "habilitation_code" varchar(30),
        "address" varchar(200),
        "city" varchar(100),
        "phone" varchar(40),
        "filing_email" varchar(160),
        "website_url" varchar(250),
        "payment_term_days" integer NOT NULL DEFAULT 30,
        "notes" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_payers" PRIMARY KEY ("id"),
        CONSTRAINT "uq_payers_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_payers_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payers_type" CHECK ("type" IN ('eps_contributivo','eps_subsidiado','medicina_prepagada','poliza_salud','soat','arl','regimen_especial','entidad_territorial','particular','otro')),
        CONSTRAINT "chk_payers_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_payers_regime" CHECK ("regime" IS NULL OR "regime" IN ('contributivo','subsidiado','especial','excepcion','no_aplica')),
        CONSTRAINT "chk_payers_nit" CHECK ("nit" ~ '^[0-9]{6,15}$'),
        CONSTRAINT "chk_payers_verification_digit" CHECK ("verification_digit" IS NULL OR "verification_digit" ~ '^[0-9]$'),
        CONSTRAINT "chk_payers_payment_term_days" CHECK ("payment_term_days" BETWEEN 0 AND 365)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payers_tenant_status" ON "payers" ("tenant_id", "status")')
    await queryRunner.query('CREATE INDEX "idx_payers_tenant_type" ON "payers" ("tenant_id", "type")')
    await queryRunner.query('CREATE INDEX "idx_payers_tenant_nit" ON "payers" ("tenant_id", "nit")')

    // ── Vínculo cobertura → pagador ────────────────────────────────────────
    await queryRunner.query('ALTER TABLE "insurance_coverages" ADD COLUMN "payer_id" uuid')
    await queryRunner.query(
      'ALTER TABLE "insurance_coverages" ADD CONSTRAINT "fk_insurance_coverages_payer" FOREIGN KEY ("payer_id") REFERENCES "payers" ("id") ON DELETE RESTRICT'
    )
    await queryRunner.query('CREATE INDEX "idx_insurance_coverages_payer" ON "insurance_coverages" ("tenant_id", "payer_id")')

    // ── RLS por tenant ─────────────────────────────────────────────────────
    await queryRunner.query('ALTER TABLE "payers" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "payers_tenant_isolation" ON "payers"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
      WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "payers" TO hospital_app;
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

    await queryRunner.query('DROP INDEX IF EXISTS "idx_insurance_coverages_payer"')
    await queryRunner.query('ALTER TABLE "insurance_coverages" DROP CONSTRAINT IF EXISTS "fk_insurance_coverages_payer"')
    await queryRunner.query('ALTER TABLE "insurance_coverages" DROP COLUMN IF EXISTS "payer_id"')

    await queryRunner.query('DROP POLICY IF EXISTS "payers_tenant_isolation" ON "payers"')
    await queryRunner.query('DROP TABLE IF EXISTS "payers"')
  }
}
