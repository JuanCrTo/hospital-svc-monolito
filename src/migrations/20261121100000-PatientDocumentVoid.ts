import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * El personal puede anular un documento cargado por error: borrado lógico con motivo (el archivo se conserva en el
 * almacenamiento por trazabilidad clínica). Un documento anulado siempre tiene quién, cuándo y por qué.
 */
export class PatientDocumentVoid20261121100000 implements MigrationInterface {
  name = 'PatientDocumentVoid20261121100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        ADD COLUMN "void_reason" varchar(500),
        ADD CONSTRAINT "chk_patient_documents_void_reason" CHECK ("void_reason" IS NULL OR "deleted_at" IS NOT NULL),
        ADD CONSTRAINT "chk_patient_documents_deleted_by" CHECK ("deleted_at" IS NULL OR "deleted_by" IS NOT NULL)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_documents"
        DROP CONSTRAINT "chk_patient_documents_deleted_by",
        DROP CONSTRAINT "chk_patient_documents_void_reason",
        DROP COLUMN "void_reason"
    `)
  }
}
