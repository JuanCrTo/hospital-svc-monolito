import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Solicitudes del paciente (portal) sobre una fórmula suya: renovación (la decide un médico, que luego prescribe por el
 * flujo normal; aprobar NO crea otra fórmula) o entrega (la gestiona farmacia). Estados:
 *   pending → approved | rejected | cancelled (el paciente) ; entrega: pending|approved → dispensed.
 * Solo cambia el estado y los datos de resolución (trigger); nunca se borran. Una sola solicitud abierta por fórmula y tipo.
 */
export class PatientMedicationRequests20261122100000 implements MigrationInterface {
  name = 'PatientMedicationRequests20261122100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "patient_medication_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
        "facility_id" uuid NOT NULL REFERENCES "facilities"("id") ON DELETE RESTRICT,
        "patient_id" uuid NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
        "prescription_id" uuid NOT NULL REFERENCES "prescriptions"("id") ON DELETE RESTRICT,
        "type" varchar(10) NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'pending',
        "patient_note" varchar(500),
        "requested_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "resolved_at" timestamptz,
        "resolved_by" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
        "resolution_reason" varchar(500),
        CONSTRAINT "chk_pmr_type" CHECK ("type" IN ('renewal', 'delivery')),
        CONSTRAINT "chk_pmr_status" CHECK ("status" IN ('pending', 'approved', 'rejected', 'dispensed', 'cancelled')),
        CONSTRAINT "chk_pmr_renewal_not_dispensed" CHECK ("type" = 'delivery' OR "status" <> 'dispensed'),
        CONSTRAINT "chk_pmr_resolution" CHECK (
          ("status" = 'pending' AND "resolved_at" IS NULL AND "resolved_by" IS NULL)
          OR ("status" <> 'pending' AND "resolved_at" IS NOT NULL AND "resolved_by" IS NOT NULL)
        ),
        CONSTRAINT "chk_pmr_reason" CHECK ("status" NOT IN ('approved', 'rejected', 'dispensed') OR length(btrim("resolution_reason")) >= 5)
      )
    `)
    // Una sola solicitud abierta por fórmula y tipo (también ante peticiones simultáneas).
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_pmr_open" ON "patient_medication_requests" ("prescription_id", "type")
      WHERE "status" = 'pending' OR ("type" = 'delivery' AND "status" = 'approved')
    `)
    await queryRunner.query('CREATE INDEX "idx_pmr_patient" ON "patient_medication_requests" ("tenant_id", "patient_id", "created_at" DESC)')
    await queryRunner.query('CREATE INDEX "idx_pmr_inbox" ON "patient_medication_requests" ("tenant_id", "facility_id", "status", "created_at")')

    await queryRunner.query(`
      CREATE FUNCTION patient_medication_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'patient_medication_requests cannot be deleted';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
          OR NEW.patient_id IS DISTINCT FROM OLD.patient_id OR NEW.prescription_id IS DISTINCT FROM OLD.prescription_id
          OR NEW.type IS DISTINCT FROM OLD.type OR NEW.patient_note IS DISTINCT FROM OLD.patient_note
          OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'patient_medication_requests: only the status transition can change';
        END IF;
        IF NOT (
          (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'cancelled'))
          OR (OLD.type = 'delivery' AND OLD.status IN ('pending', 'approved') AND NEW.status = 'dispensed')
        ) THEN
          RAISE EXCEPTION 'patient_medication_requests: invalid transition % -> %', OLD.status, NEW.status;
        END IF;
        RETURN NEW;
      END $$
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_pmr_guard" BEFORE UPDATE OR DELETE ON "patient_medication_requests"
      FOR EACH ROW EXECUTE FUNCTION patient_medication_request_guard()
    `)

    await queryRunner.query('ALTER TABLE "patient_medication_requests" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query('ALTER TABLE "patient_medication_requests" FORCE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "patient_medication_requests_tenant_isolation" ON "patient_medication_requests"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "patient_medication_requests" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "patient_medication_requests" FROM hospital_app;
        END IF;
      END $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "patient_medication_requests"')
    await queryRunner.query('DROP FUNCTION IF EXISTS patient_medication_request_guard()')
  }
}
