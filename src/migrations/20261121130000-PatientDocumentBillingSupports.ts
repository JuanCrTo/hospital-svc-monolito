import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Soportes de facturación en el repositorio documental del paciente: factura (PDF firmado, soportes de cobro), respuesta
 * a glosa y autorización de la aseguradora. Cada soporte queda ligado a su recurso (factura, glosa o autorización) y la
 * categoría exige esa referencia. La respuesta a glosa guarda también la factura glosada para listarla desde la factura.
 * No se muestran en el portal del paciente (son documentos del trámite con la aseguradora).
 */
export class PatientDocumentBillingSupports20261121130000 implements MigrationInterface {
  name = 'PatientDocumentBillingSupports20261121130000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        ADD COLUMN "invoice_id" uuid,
        ADD COLUMN "glosa_id" uuid,
        ADD COLUMN "service_authorization_id" uuid,
        ADD CONSTRAINT "fk_patient_documents_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_patient_documents_glosa" FOREIGN KEY ("glosa_id") REFERENCES "claim_glosas" ("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "fk_patient_documents_service_authorization" FOREIGN KEY ("service_authorization_id") REFERENCES "service_authorizations" ("id") ON DELETE RESTRICT,
        DROP CONSTRAINT "chk_patient_documents_category",
        ADD CONSTRAINT "chk_patient_documents_category" CHECK ("category" IN ('identity','insurance_card','external_result','medical_report','referral','consent','disability_certificate','discharge_summary','invoice_support','claim_response','authorization_support','other')),
        ADD CONSTRAINT "chk_patient_documents_billing_reference" CHECK (
          CASE "category"
            WHEN 'invoice_support' THEN "invoice_id" IS NOT NULL AND "glosa_id" IS NULL AND "service_authorization_id" IS NULL
            WHEN 'claim_response' THEN "glosa_id" IS NOT NULL AND "invoice_id" IS NOT NULL AND "service_authorization_id" IS NULL
            WHEN 'authorization_support' THEN "service_authorization_id" IS NOT NULL AND "invoice_id" IS NULL AND "glosa_id" IS NULL
            ELSE "invoice_id" IS NULL AND "glosa_id" IS NULL AND "service_authorization_id" IS NULL
          END
        )
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_patient_documents_invoice" ON "patient_documents" ("tenant_id", "invoice_id") WHERE "invoice_id" IS NOT NULL'
    )
    await queryRunner.query(
      'CREATE INDEX "idx_patient_documents_glosa" ON "patient_documents" ("tenant_id", "glosa_id") WHERE "glosa_id" IS NOT NULL'
    )
    await queryRunner.query(
      'CREATE INDEX "idx_patient_documents_service_authorization" ON "patient_documents" ("tenant_id", "service_authorization_id") WHERE "service_authorization_id" IS NOT NULL'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_patient_documents_service_authorization"')
    await queryRunner.query('DROP INDEX IF EXISTS "idx_patient_documents_glosa"')
    await queryRunner.query('DROP INDEX IF EXISTS "idx_patient_documents_invoice"')
    await queryRunner.query(`DELETE FROM "patient_documents" WHERE "category" IN ('invoice_support','claim_response','authorization_support')`)
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        DROP CONSTRAINT "chk_patient_documents_billing_reference",
        DROP CONSTRAINT "chk_patient_documents_category",
        ADD CONSTRAINT "chk_patient_documents_category" CHECK ("category" IN ('identity','insurance_card','external_result','medical_report','referral','consent','disability_certificate','discharge_summary','other')),
        DROP CONSTRAINT "fk_patient_documents_service_authorization",
        DROP CONSTRAINT "fk_patient_documents_glosa",
        DROP CONSTRAINT "fk_patient_documents_invoice",
        DROP COLUMN "service_authorization_id",
        DROP COLUMN "glosa_id",
        DROP COLUMN "invoice_id"
    `)
  }
}
