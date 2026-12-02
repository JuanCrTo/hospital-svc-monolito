import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Marca de confidencialidad (solo portal del paciente) en diagnósticos y notas clínicas.
 *
 * - Columna `confidential boolean NULL`: forma parte del registro inmutable (trigger `prevent_modification`), así que
 *   solo cambia con una ENMIENDA (nueva versión con motivo, auditada). No se hace UPDATE de filas existentes.
 * - `NULL` = registro anterior a la marca: el portal aplica la regla por defecto (CIE-10 F, VIH, violencia sexual) para
 *   no exponer de golpe información sensible ya registrada; en notas legadas, si la atención tiene un diagnóstico
 *   confidencial, la nota de egreso tampoco se muestra.
 * - Las filas nuevas creadas por la API siempre guardan true/false.
 */
export class ClinicalConfidentiality20261122140000 implements MigrationInterface {
  name = 'ClinicalConfidentiality20261122140000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "diagnoses" ADD COLUMN "confidential" boolean')
    await queryRunner.query('ALTER TABLE "clinical_notes" ADD COLUMN "confidential" boolean')
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "clinical_notes" DROP COLUMN "confidential"')
    await queryRunner.query('ALTER TABLE "diagnoses" DROP COLUMN "confidential"')
  }
}
