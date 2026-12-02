import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const TENANT_TABLES = ['employee_contracts', 'employee_contract_salaries', 'payroll_parameters', 'payroll_periods', 'payroll_receipts', 'payroll_lines', 'payroll_inputs']

const PERMISSIONS: Array<[string, string]> = [
  ['payroll:read', 'Consultar nómina: contratos, salarios, periodos, recibos y reportes de costo laboral (lecturas auditadas)'],
  ['payroll:write', 'Registrar contratos y cambios de salario, periodos, conceptos de entrada y liquidar nómina'],
  ['payroll:config', 'Configurar los parámetros de nómina por año (salario mínimo, tasas, recargos)'],
  ['payroll:approve', 'Aprobar y cerrar periodos de nómina liquidados (distinto de quien liquida)'],
  ['payroll:pay', 'Marcar como pagado un periodo de nómina aprobado (distinto de quien aprueba)'],
  ['payroll:self', 'Consultar las propias colillas de pago y el saldo de vacaciones']
]

/** Parámetros porcentuales (0..100). Los valores NO se siembran: los configura el hospital con contabilidad/asesoría legal. */
const RATE_COLUMNS = [
  'health_employee_rate',
  'pension_employee_rate',
  'health_employer_rate',
  'pension_employer_rate',
  'arl_rate_class_1',
  'arl_rate_class_2',
  'arl_rate_class_3',
  'arl_rate_class_4',
  'arl_rate_class_5',
  'compensation_fund_rate',
  'icbf_rate',
  'sena_rate',
  'severance_rate',
  'severance_interest_rate',
  'bonus_rate',
  'vacation_rate',
  'solidarity_rate',
  'integral_base_percent',
  'sick_leave_pay_pct',
  'parental_leave_pay_pct'
]
/** Recargos sobre el valor de la hora ordinaria (pueden superar 100 %, p. ej. dominical + extra nocturna). */
const SURCHARGE_COLUMNS = [
  'extra_day_surcharge',
  'extra_night_surcharge',
  'night_surcharge',
  'sunday_surcharge',
  'extra_sunday_day_surcharge',
  'extra_sunday_night_surcharge'
]

const HOUR_CONCEPTS = [
  'hora_extra_diurna',
  'hora_extra_nocturna',
  'recargo_nocturno',
  'recargo_dominical',
  'hora_extra_dominical_diurna',
  'hora_extra_dominical_nocturna'
]
const AMOUNT_CONCEPTS = ['bonificacion_salarial', 'bonificacion_no_salarial', 'libranza', 'otra_deduccion']

const list = (items: string[]) => items.map(item => `'${item}'`).join(',')

/**
 * Nómina y gestión básica de personal. Las reglas críticas las hace cumplir la BD:
 * - Un solo contrato vigente por empleado en cada fecha (EXCLUDE) y salarios versionados e inmutables.
 * - Periodos con estados borrador → liquidada → aprobada → pagada → cerrada (trigger), sin solapar por tipo (EXCLUDE),
 *   quien liquida ≠ quien aprueba ≠ quien paga (CHECK), totales del periodo calculados desde los recibos.
 * - Los totales de cada recibo salen SOLO de sus líneas (trigger) y no se pueden escribir directamente.
 * - Nada cambia (conceptos, líneas, recibos, parámetros del año) una vez el periodo sale de borrador.
 * Los parámetros legales (tasas, salario mínimo...) NO se siembran: deben confirmarse con contabilidad/asesoría legal.
 */
export class Payroll20261117200000 implements MigrationInterface {
  name = 'Payroll20261117200000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist')

    // ── Contratos laborales ────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "employee_contracts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "contract_type" varchar(30) NOT NULL,
        "salary_type" varchar(15) NOT NULL,
        "start_date" date NOT NULL,
        "end_date" date,
        "position_title" varchar(160) NOT NULL,
        "department_id" uuid,
        "arl_risk_class" smallint NOT NULL,
        "termination_reason" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_employee_contracts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employee_contracts_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employee_contracts_department" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_employee_contracts_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_employee_contracts_type" CHECK ("contract_type" IN ('termino_indefinido','termino_fijo','prestacion_servicios','aprendizaje')),
        CONSTRAINT "chk_employee_contracts_salary_type" CHECK ("salary_type" IN ('ordinario','integral')),
        CONSTRAINT "chk_employee_contracts_dates" CHECK ("end_date" IS NULL OR "end_date" >= "start_date"),
        CONSTRAINT "chk_employee_contracts_fixed_end" CHECK ("contract_type" NOT IN ('termino_fijo','aprendizaje') OR "end_date" IS NOT NULL),
        CONSTRAINT "chk_employee_contracts_arl" CHECK ("arl_risk_class" BETWEEN 1 AND 5),
        CONSTRAINT "ex_employee_contracts_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "employee_id" WITH =, daterange("start_date", "end_date", '[]') WITH &&
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_employee_contracts_employee" ON "employee_contracts" ("employee_id", "start_date")')
    await queryRunner.query('CREATE INDEX "idx_employee_contracts_tenant_dates" ON "employee_contracts" ("tenant_id", "start_date", "end_date")')

    await queryRunner.query(`
      CREATE FUNCTION payroll_contracts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE last_version date;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Employment contracts cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          PERFORM 1 FROM "employees" WHERE "id" = NEW."employee_id" AND "tenant_id" = NEW."tenant_id";
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Employee not found in this hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        -- Solo se puede cerrar el contrato (fecha de fin y motivo); el salario va por versiones.
        IF (to_jsonb(NEW) - ARRAY['end_date', 'termination_reason', 'updated_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['end_date', 'termination_reason', 'updated_at']) THEN
          RAISE EXCEPTION 'Only the end date of an employment contract can change (salary changes create a new version)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."end_date" IS DISTINCT FROM OLD."end_date" THEN
          IF NEW."end_date" IS NULL OR (OLD."end_date" IS NOT NULL AND NEW."end_date" >= OLD."end_date") THEN
            RAISE EXCEPTION 'A contract end date can only be set or moved earlier' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT max("effective_from") INTO last_version FROM "employee_contract_salaries" WHERE "contract_id" = OLD."id";
          IF last_version IS NOT NULL AND NEW."end_date" < last_version THEN
            RAISE EXCEPTION 'The contract cannot end before its latest salary version takes effect' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_employee_contracts_guard" BEFORE INSERT OR UPDATE OR DELETE ON "employee_contracts" FOR EACH ROW EXECUTE FUNCTION payroll_contracts_guard()'
    )

    // ── Versiones de salario (historial inmutable) ─────────────────────────
    await queryRunner.query(`
      CREATE TABLE "employee_contract_salaries" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "contract_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "base_salary" numeric(14,2) NOT NULL,
        "effective_from" date NOT NULL,
        "reason" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_contract_salaries_effective" UNIQUE ("contract_id", "effective_from"),
        CONSTRAINT "fk_contract_salaries_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contract_salaries_contract" FOREIGN KEY ("contract_id") REFERENCES "employee_contracts" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contract_salaries_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contract_salaries_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_contract_salaries_amount" CHECK ("base_salary" > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_contract_salaries_contract" ON "employee_contract_salaries" ("contract_id", "effective_from")')
    await queryRunner.query(`
      CREATE FUNCTION payroll_salary_versions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE c record; last_version date;
      BEGIN
        SELECT "tenant_id", "employee_id", "start_date", "end_date" INTO c FROM "employee_contracts" WHERE "id" = NEW."contract_id" FOR SHARE;
        IF NOT FOUND OR c."tenant_id" <> NEW."tenant_id" OR c."employee_id" <> NEW."employee_id" THEN
          RAISE EXCEPTION 'Contract not found for this employee' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."effective_from" < c."start_date" OR (c."end_date" IS NOT NULL AND NEW."effective_from" > c."end_date") THEN
          RAISE EXCEPTION 'A salary version must take effect within the contract dates' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT max("effective_from") INTO last_version FROM "employee_contract_salaries" WHERE "contract_id" = NEW."contract_id";
        IF last_version IS NOT NULL AND NEW."effective_from" <= last_version THEN
          RAISE EXCEPTION 'A new salary version must take effect after the latest one (%)', last_version USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_contract_salaries_guard" BEFORE INSERT ON "employee_contract_salaries" FOR EACH ROW EXECUTE FUNCTION payroll_salary_versions_guard()'
    )
    await queryRunner.query(
      'CREATE TRIGGER "trg_contract_salaries_immutable" BEFORE UPDATE OR DELETE ON "employee_contract_salaries" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    // ── Parámetros por hospital y año (sin valores sembrados) ──────────────
    const rateChecks = RATE_COLUMNS.map(col => `CONSTRAINT "chk_payroll_params_${col}" CHECK ("${col}" >= 0 AND "${col}" <= 100)`)
    const surchargeChecks = SURCHARGE_COLUMNS.map(col => `CONSTRAINT "chk_payroll_params_${col}" CHECK ("${col}" >= 0 AND "${col}" <= 300)`)
    await queryRunner.query(`
      CREATE TABLE "payroll_parameters" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "year" smallint NOT NULL,
        "minimum_wage" numeric(14,2) NOT NULL,
        "transport_allowance" numeric(14,2) NOT NULL,
        "transport_cap_smmv" numeric(6,2) NOT NULL,
        "monthly_hours" numeric(6,2) NOT NULL,
        ${RATE_COLUMNS.filter(c => c !== 'integral_base_percent' && !c.endsWith('_pct')).map(c => `"${c}" numeric(7,4) NOT NULL`).join(',\n        ')},
        "integral_base_percent" numeric(7,4) NOT NULL,
        "sick_leave_pay_pct" numeric(7,4) NOT NULL,
        "parental_leave_pay_pct" numeric(7,4) NOT NULL,
        "solidarity_threshold_smmv" numeric(6,2) NOT NULL,
        "contribution_cap_smmv" numeric(6,2) NOT NULL,
        "vacation_days_per_year" numeric(5,2) NOT NULL,
        ${SURCHARGE_COLUMNS.map(c => `"${c}" numeric(7,4) NOT NULL`).join(',\n        ')},
        "created_by" uuid NOT NULL,
        "updated_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_payroll_parameters_year" UNIQUE ("tenant_id", "year"),
        CONSTRAINT "fk_payroll_parameters_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_parameters_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_parameters_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payroll_params_year" CHECK ("year" BETWEEN 2000 AND 2100),
        CONSTRAINT "chk_payroll_params_minimum_wage" CHECK ("minimum_wage" > 0),
        CONSTRAINT "chk_payroll_params_transport" CHECK ("transport_allowance" >= 0),
        CONSTRAINT "chk_payroll_params_transport_cap" CHECK ("transport_cap_smmv" > 0 AND "transport_cap_smmv" <= 100),
        CONSTRAINT "chk_payroll_params_hours" CHECK ("monthly_hours" > 0 AND "monthly_hours" <= 744),
        CONSTRAINT "chk_payroll_params_solidarity_threshold" CHECK ("solidarity_threshold_smmv" > 0 AND "solidarity_threshold_smmv" <= 1000),
        CONSTRAINT "chk_payroll_params_cap" CHECK ("contribution_cap_smmv" > 0 AND "contribution_cap_smmv" <= 1000),
        CONSTRAINT "chk_payroll_params_vacation_days" CHECK ("vacation_days_per_year" >= 0 AND "vacation_days_per_year" <= 365),
        CONSTRAINT "chk_payroll_params_integral" CHECK ("integral_base_percent" > 0),
        ${[...rateChecks, ...surchargeChecks].join(',\n        ')}
      )
    `)
    await queryRunner.query(`
      CREATE FUNCTION payroll_parameters_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Payroll parameters cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" <> OLD."tenant_id" OR NEW."year" <> OLD."year" THEN
          RAISE EXCEPTION 'The hospital and year of payroll parameters cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF EXISTS (
          SELECT 1 FROM "payroll_periods"
          WHERE "tenant_id" = OLD."tenant_id" AND EXTRACT(YEAR FROM "period_start")::int = OLD."year" AND "status" <> 'borrador'
        ) THEN
          RAISE EXCEPTION 'Parameters for % are locked: a payroll period of that year was already liquidated', OLD."year" USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_parameters_guard" BEFORE UPDATE OR DELETE ON "payroll_parameters" FOR EACH ROW EXECUTE FUNCTION payroll_parameters_guard()'
    )

    // ── Periodos de nómina ─────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "payroll_periods" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "period_type" varchar(10) NOT NULL,
        "period_start" date NOT NULL,
        "period_end" date NOT NULL,
        "status" varchar(15) NOT NULL DEFAULT 'borrador',
        "employee_count" integer NOT NULL DEFAULT 0,
        "total_earned" numeric(14,2) NOT NULL DEFAULT 0,
        "total_deductions" numeric(14,2) NOT NULL DEFAULT 0,
        "total_net" numeric(14,2) NOT NULL DEFAULT 0,
        "total_employer_contributions" numeric(14,2) NOT NULL DEFAULT 0,
        "total_provisions" numeric(14,2) NOT NULL DEFAULT 0,
        "parameters_snapshot" jsonb,
        "liquidated_by" uuid,
        "liquidated_at" timestamptz,
        "approved_by" uuid,
        "approved_at" timestamptz,
        "paid_by" uuid,
        "paid_at" timestamptz,
        "closed_by" uuid,
        "closed_at" timestamptz,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_payroll_periods_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_payroll_periods_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_periods_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_periods_liquidated_by" FOREIGN KEY ("liquidated_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_periods_approved_by" FOREIGN KEY ("approved_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_periods_paid_by" FOREIGN KEY ("paid_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_periods_closed_by" FOREIGN KEY ("closed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payroll_periods_type" CHECK ("period_type" IN ('mensual','quincenal')),
        CONSTRAINT "chk_payroll_periods_status" CHECK ("status" IN ('borrador','liquidada','aprobada','pagada','cerrada')),
        CONSTRAINT "chk_payroll_periods_dates" CHECK ("period_end" >= "period_start"),
        CONSTRAINT "chk_payroll_periods_year" CHECK (EXTRACT(YEAR FROM "period_start") = EXTRACT(YEAR FROM "period_end")),
        CONSTRAINT "chk_payroll_periods_length" CHECK (
          ("period_type" = 'mensual' AND "period_end" - "period_start" <= 30) OR ("period_type" = 'quincenal' AND "period_end" - "period_start" <= 15)
        ),
        CONSTRAINT "chk_payroll_periods_totals" CHECK (
          "total_earned" >= 0 AND "total_deductions" >= 0 AND "total_employer_contributions" >= 0 AND "total_provisions" >= 0
          AND "total_net" = "total_earned" - "total_deductions" AND "employee_count" >= 0
        ),
        CONSTRAINT "chk_payroll_periods_liquidated" CHECK ("status" = 'borrador' OR ("liquidated_by" IS NOT NULL AND "liquidated_at" IS NOT NULL AND "parameters_snapshot" IS NOT NULL)),
        CONSTRAINT "chk_payroll_periods_approved" CHECK ("status" IN ('borrador','liquidada') OR ("approved_by" IS NOT NULL AND "approved_at" IS NOT NULL)),
        CONSTRAINT "chk_payroll_periods_paid" CHECK ("status" NOT IN ('pagada','cerrada') OR ("paid_by" IS NOT NULL AND "paid_at" IS NOT NULL)),
        CONSTRAINT "chk_payroll_periods_closed" CHECK ("status" <> 'cerrada' OR ("closed_by" IS NOT NULL AND "closed_at" IS NOT NULL)),
        CONSTRAINT "chk_payroll_periods_sod_approve" CHECK ("approved_by" IS NULL OR "approved_by" <> "liquidated_by"),
        CONSTRAINT "chk_payroll_periods_sod_pay" CHECK ("paid_by" IS NULL OR "paid_by" <> "approved_by"),
        CONSTRAINT "ex_payroll_periods_overlap" EXCLUDE USING gist (
          "tenant_id" WITH =, "period_type" WITH =, daterange("period_start", "period_end", '[]') WITH &&
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payroll_periods_tenant_start" ON "payroll_periods" ("tenant_id", "period_start")')

    // ── Recibos (colillas) ─────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "payroll_receipts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "period_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "contract_id" uuid NOT NULL,
        "employee_code" varchar(20) NOT NULL,
        "employee_name" varchar(260) NOT NULL,
        "document_type" varchar(5) NOT NULL,
        "document_number" varchar(30) NOT NULL,
        "position_title" varchar(160) NOT NULL,
        "department_id" uuid,
        "department_name" varchar(200),
        "contract_type" varchar(30) NOT NULL,
        "salary_type" varchar(15) NOT NULL,
        "monthly_salary" numeric(14,2) NOT NULL,
        "days_paid" numeric(6,2) NOT NULL,
        "days_unpaid" numeric(6,2) NOT NULL DEFAULT 0,
        "total_earned" numeric(14,2) NOT NULL DEFAULT 0,
        "total_deductions" numeric(14,2) NOT NULL DEFAULT 0,
        "net_pay" numeric(14,2) NOT NULL DEFAULT 0,
        "total_employer_contributions" numeric(14,2) NOT NULL DEFAULT 0,
        "total_provisions" numeric(14,2) NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_payroll_receipts_period_employee" UNIQUE ("period_id", "employee_id"),
        CONSTRAINT "fk_payroll_receipts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_receipts_period" FOREIGN KEY ("period_id") REFERENCES "payroll_periods" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_receipts_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_receipts_contract" FOREIGN KEY ("contract_id") REFERENCES "employee_contracts" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payroll_receipts_amounts" CHECK (
          "monthly_salary" > 0 AND "days_paid" >= 0 AND "days_unpaid" >= 0
          AND "total_earned" >= 0 AND "total_deductions" >= 0 AND "total_employer_contributions" >= 0 AND "total_provisions" >= 0
        ),
        CONSTRAINT "chk_payroll_receipts_net" CHECK ("net_pay" = "total_earned" - "total_deductions")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payroll_receipts_employee" ON "payroll_receipts" ("tenant_id", "employee_id")')

    await queryRunner.query(`
      CREATE TABLE "payroll_lines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "receipt_id" uuid NOT NULL,
        "period_id" uuid NOT NULL,
        "concept_code" varchar(40) NOT NULL,
        "description" varchar(200) NOT NULL,
        "line_type" varchar(20) NOT NULL,
        "quantity" numeric(10,2),
        "base" numeric(14,2),
        "rate" numeric(9,4),
        "amount" numeric(14,2) NOT NULL,
        "source" varchar(15) NOT NULL DEFAULT 'calculado',
        "input_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_payroll_lines_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_lines_receipt" FOREIGN KEY ("receipt_id") REFERENCES "payroll_receipts" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_lines_period" FOREIGN KEY ("period_id") REFERENCES "payroll_periods" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payroll_lines_type" CHECK ("line_type" IN ('devengo','deduccion','aporte_empleador','provision')),
        CONSTRAINT "chk_payroll_lines_source" CHECK ("source" IN ('calculado','concepto')),
        CONSTRAINT "chk_payroll_lines_amount" CHECK ("amount" >= 0 AND ("base" IS NULL OR "base" >= 0) AND ("quantity" IS NULL OR "quantity" >= 0) AND ("rate" IS NULL OR ("rate" >= 0 AND "rate" <= 1000)))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payroll_lines_receipt" ON "payroll_lines" ("receipt_id")')
    await queryRunner.query('CREATE INDEX "idx_payroll_lines_period_type" ON "payroll_lines" ("period_id", "line_type")')

    // ── Conceptos de entrada (horas extra, bonificaciones, deducciones) ────
    await queryRunner.query(`
      CREATE TABLE "payroll_inputs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "period_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "concept_type" varchar(40) NOT NULL,
        "hours" numeric(8,2),
        "amount" numeric(14,2),
        "description" varchar(300),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "voided_at" timestamptz,
        "voided_by" uuid,
        "void_reason" varchar(300),
        CONSTRAINT "fk_payroll_inputs_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_inputs_period" FOREIGN KEY ("period_id") REFERENCES "payroll_periods" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_inputs_employee" FOREIGN KEY ("employee_id") REFERENCES "employees" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_inputs_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payroll_inputs_voided_by" FOREIGN KEY ("voided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payroll_inputs_shape" CHECK (
          ("concept_type" IN (${list(HOUR_CONCEPTS)}) AND "hours" > 0 AND "hours" <= 744 AND "amount" IS NULL)
          OR ("concept_type" IN (${list(AMOUNT_CONCEPTS)}) AND "amount" > 0 AND "hours" IS NULL)
        ),
        CONSTRAINT "chk_payroll_inputs_void" CHECK (
          ("voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL) OR ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND length(btrim("void_reason")) > 0)
        )
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payroll_inputs_period" ON "payroll_inputs" ("period_id", "employee_id")')

    // ── Triggers: periodos ─────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION payroll_periods_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        allowed text[];
        n integer; earned numeric; deductions numeric; employer numeric; provisions numeric;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Payroll periods cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'borrador' THEN
            RAISE EXCEPTION 'A payroll period starts as a draft' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF OLD."status" = 'cerrada' THEN
          RAISE EXCEPTION 'Payroll period % is closed and can no longer change', OLD."number" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = OLD."status" THEN
          IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
            RAISE EXCEPTION 'Payroll period % is % and its data can no longer change', OLD."number", OLD."status" USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NOT ((OLD."status", NEW."status") IN (('borrador','liquidada'), ('liquidada','borrador'), ('liquidada','aprobada'), ('aprobada','pagada'), ('pagada','cerrada'))) THEN
          RAISE EXCEPTION 'Invalid payroll period transition from % to %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
        END IF;

        IF (OLD."status" = 'borrador' AND NEW."status" = 'liquidada') OR (OLD."status" = 'liquidada' AND NEW."status" = 'borrador') THEN
          allowed := ARRAY['status','liquidated_by','liquidated_at','parameters_snapshot','employee_count','total_earned','total_deductions','total_net','total_employer_contributions','total_provisions','updated_at'];
        ELSIF NEW."status" = 'aprobada' THEN
          allowed := ARRAY['status','approved_by','approved_at','updated_at'];
        ELSIF NEW."status" = 'pagada' THEN
          allowed := ARRAY['status','paid_by','paid_at','updated_at'];
        ELSE
          allowed := ARRAY['status','closed_by','closed_at','updated_at'];
        END IF;
        IF (to_jsonb(NEW) - allowed) IS DISTINCT FROM (to_jsonb(OLD) - allowed) THEN
          RAISE EXCEPTION 'This transition cannot change other fields of the payroll period' USING ERRCODE = 'restrict_violation';
        END IF;

        IF OLD."status" = 'borrador' THEN
          -- Los totales del periodo salen de los recibos, no de quien liquida.
          SELECT count(*), COALESCE(sum("total_earned"), 0), COALESCE(sum("total_deductions"), 0),
                 COALESCE(sum("total_employer_contributions"), 0), COALESCE(sum("total_provisions"), 0)
            INTO n, earned, deductions, employer, provisions
            FROM "payroll_receipts" WHERE "period_id" = OLD."id";
          IF n = 0 THEN
            RAISE EXCEPTION 'A payroll period without receipts cannot be liquidated' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."employee_count" := n; NEW."total_earned" := earned; NEW."total_deductions" := deductions;
          NEW."total_net" := earned - deductions; NEW."total_employer_contributions" := employer; NEW."total_provisions" := provisions;
        ELSIF NEW."status" = 'borrador' THEN
          NEW."employee_count" := 0; NEW."total_earned" := 0; NEW."total_deductions" := 0; NEW."total_net" := 0;
          NEW."total_employer_contributions" := 0; NEW."total_provisions" := 0;
          NEW."parameters_snapshot" := NULL; NEW."liquidated_by" := NULL; NEW."liquidated_at" := NULL;
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_periods_guard" BEFORE INSERT OR UPDATE OR DELETE ON "payroll_periods" FOR EACH ROW EXECUTE FUNCTION payroll_periods_guard()'
    )

    // ── Triggers: recibos y líneas ─────────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION payroll_receipts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE p record;
      BEGIN
        SELECT "tenant_id", "status", "number" INTO p FROM "payroll_periods" WHERE "id" = COALESCE(NEW."period_id", OLD."period_id") FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Payroll period not found' USING ERRCODE = 'restrict_violation';
        END IF;
        IF p."status" <> 'borrador' THEN
          RAISE EXCEPTION 'Receipts of period % can no longer change (status %)', p."number", p."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."tenant_id" <> p."tenant_id" THEN
            RAISE EXCEPTION 'Payroll period not found' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."total_earned" <> 0 OR NEW."total_deductions" <> 0 OR NEW."net_pay" <> 0 OR NEW."total_employer_contributions" <> 0 OR NEW."total_provisions" <> 0 THEN
            RAISE EXCEPTION 'Receipt totals are computed from their lines' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        -- UPDATE: solo el trigger de líneas (profundidad > 1) puede recalcular los totales.
        IF pg_trigger_depth() < 2 THEN
          RAISE EXCEPTION 'Receipt totals are computed from their lines and cannot be written directly' USING ERRCODE = 'restrict_violation';
        END IF;
        IF (to_jsonb(NEW) - ARRAY['total_earned','total_deductions','net_pay','total_employer_contributions','total_provisions'])
           IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['total_earned','total_deductions','net_pay','total_employer_contributions','total_provisions']) THEN
          RAISE EXCEPTION 'A payroll receipt is immutable' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_receipts_guard" BEFORE INSERT OR UPDATE OR DELETE ON "payroll_receipts" FOR EACH ROW EXECUTE FUNCTION payroll_receipts_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION payroll_receipts_net_check() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."net_pay" < 0 THEN
          RAISE EXCEPTION 'Net pay cannot be negative: deductions exceed the earnings of the receipt' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE CONSTRAINT TRIGGER "trg_payroll_receipts_net" AFTER INSERT OR UPDATE ON "payroll_receipts" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payroll_receipts_net_check()'
    )

    await queryRunner.query(`
      CREATE FUNCTION payroll_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE r record;
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          RAISE EXCEPTION 'Payroll lines are immutable' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT rc."tenant_id", rc."period_id", p."status", p."number" INTO r
          FROM "payroll_receipts" rc JOIN "payroll_periods" p ON p."id" = rc."period_id"
         WHERE rc."id" = COALESCE(NEW."receipt_id", OLD."receipt_id") FOR SHARE OF p;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Payroll receipt not found' USING ERRCODE = 'restrict_violation';
        END IF;
        IF r."status" <> 'borrador' THEN
          RAISE EXCEPTION 'Lines of period % can no longer change (status %)', r."number", r."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        NEW."period_id" := r."period_id";
        NEW."tenant_id" := r."tenant_id";
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "payroll_lines" FOR EACH ROW EXECUTE FUNCTION payroll_lines_guard()'
    )
    await queryRunner.query(`
      CREATE FUNCTION payroll_lines_totals() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE rid uuid := COALESCE(NEW."receipt_id", OLD."receipt_id");
      BEGIN
        UPDATE "payroll_receipts" r SET
          "total_earned" = s.earned, "total_deductions" = s.deductions, "net_pay" = s.earned - s.deductions,
          "total_employer_contributions" = s.employer, "total_provisions" = s.provisions
        FROM (
          SELECT COALESCE(sum("amount") FILTER (WHERE "line_type" = 'devengo'), 0) AS earned,
                 COALESCE(sum("amount") FILTER (WHERE "line_type" = 'deduccion'), 0) AS deductions,
                 COALESCE(sum("amount") FILTER (WHERE "line_type" = 'aporte_empleador'), 0) AS employer,
                 COALESCE(sum("amount") FILTER (WHERE "line_type" = 'provision'), 0) AS provisions
            FROM "payroll_lines" WHERE "receipt_id" = rid
        ) s
        WHERE r."id" = rid;
        RETURN NULL;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_lines_totals" AFTER INSERT OR DELETE ON "payroll_lines" FOR EACH ROW EXECUTE FUNCTION payroll_lines_totals()'
    )

    // ── Triggers: conceptos de entrada ─────────────────────────────────────
    await queryRunner.query(`
      CREATE FUNCTION payroll_inputs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE p record;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Payroll inputs cannot be deleted (void them instead)' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT "tenant_id", "status", "number" INTO p FROM "payroll_periods" WHERE "id" = NEW."period_id" FOR SHARE;
        IF NOT FOUND OR p."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'Payroll period not found' USING ERRCODE = 'restrict_violation';
        END IF;
        IF p."status" <> 'borrador' THEN
          RAISE EXCEPTION 'Inputs of period % can no longer change (status %)', p."number", p."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          PERFORM 1 FROM "employees" WHERE "id" = NEW."employee_id" AND "tenant_id" = NEW."tenant_id";
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Employee not found in this hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."voided_at" IS NOT NULL THEN
            RAISE EXCEPTION 'An input cannot be created voided' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        -- UPDATE: solo anular, una vez.
        IF OLD."voided_at" IS NOT NULL OR NEW."voided_at" IS NULL
           OR (to_jsonb(NEW) - ARRAY['voided_at','voided_by','void_reason']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['voided_at','voided_by','void_reason']) THEN
          RAISE EXCEPTION 'A payroll input can only be voided, once' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_payroll_inputs_guard" BEFORE INSERT OR UPDATE OR DELETE ON "payroll_inputs" FOR EACH ROW EXECUTE FUNCTION payroll_inputs_guard()'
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

    // ── Grants para el rol de aplicación (sin DELETE/TRUNCATE salvo borradores) ──
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "employee_contracts", "payroll_parameters", "payroll_periods", "payroll_inputs" TO hospital_app;
          GRANT SELECT, INSERT ON "employee_contract_salaries" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON "payroll_receipts" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "payroll_lines" TO hospital_app;
          REVOKE TRUNCATE ON "employee_contracts", "employee_contract_salaries", "payroll_parameters", "payroll_periods", "payroll_receipts", "payroll_lines", "payroll_inputs" FROM hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [codes])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" = 'payroll_period'`)
    for (const table of ['payroll_inputs', 'payroll_lines', 'payroll_receipts', 'payroll_periods', 'payroll_parameters', 'employee_contract_salaries', 'employee_contracts']) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}" CASCADE`)
    }
    for (const fn of [
      'payroll_inputs_guard',
      'payroll_lines_totals',
      'payroll_lines_guard',
      'payroll_receipts_net_check',
      'payroll_receipts_guard',
      'payroll_periods_guard',
      'payroll_parameters_guard',
      'payroll_salary_versions_guard',
      'payroll_contracts_guard'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}()`)
    }
  }
}
