import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Documentos del paciente ligados a un encuentro (consentimientos firmados, incapacidades, epicrisis en PDF) y la
 * categoría `discharge_summary`. El documento es un soporte aparte: no altera la historia clínica sellada del encuentro.
 */
export class PatientDocumentEncounter20261120120000 implements MigrationInterface {
  name = 'PatientDocumentEncounter20261120120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        ADD COLUMN "encounter_id" uuid,
        ADD CONSTRAINT "fk_patient_documents_encounter" FOREIGN KEY ("encounter_id") REFERENCES "encounters" ("id") ON DELETE RESTRICT,
        DROP CONSTRAINT "chk_patient_documents_category",
        ADD CONSTRAINT "chk_patient_documents_category" CHECK ("category" IN ('identity','insurance_card','external_result','medical_report','referral','consent','disability_certificate','discharge_summary','other'))
    `)
    await queryRunner.query(
      'CREATE INDEX "idx_patient_documents_encounter" ON "patient_documents" ("tenant_id", "encounter_id") WHERE "encounter_id" IS NOT NULL'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_patient_documents_encounter"')
    await queryRunner.query(`DELETE FROM "patient_documents" WHERE "category" = 'discharge_summary'`)
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        DROP CONSTRAINT "chk_patient_documents_category",
        ADD CONSTRAINT "chk_patient_documents_category" CHECK ("category" IN ('identity','insurance_card','external_result','medical_report','referral','consent','disability_certificate','other')),
        DROP CONSTRAINT "fk_patient_documents_encounter",
        DROP COLUMN "encounter_id"
    `)
  }
}
