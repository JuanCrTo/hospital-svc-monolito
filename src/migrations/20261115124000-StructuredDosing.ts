import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Dosificación estructurada (Fase 2 · 5.5).
 * - Medicamento: unidad de dosis y dosis máxima diaria (opcional; si existe, la API valida contra ella).
 * - Línea de prescripción: dosis, unidad, vía, intervalo (h) y duración (días) numéricos.
 *   El CHECK de completitud es NOT VALID: las líneas históricas (texto libre) se conservan tal cual,
 *   pero toda línea nueva debe venir estructurada.
 */
export class StructuredDosing20261115124000 implements MigrationInterface {
  name = 'StructuredDosing20261115124000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "medications"
        ADD COLUMN "dose_unit" varchar(20),
        ADD COLUMN "max_daily_dose" numeric(12, 3),
        ADD CONSTRAINT "chk_medications_max_daily_dose" CHECK ("max_daily_dose" IS NULL OR ("max_daily_dose" > 0 AND "dose_unit" IS NOT NULL))
    `)
    await queryRunner.query(`
      ALTER TABLE "prescription_lines"
        ADD COLUMN "dose_amount" numeric(12, 3),
        ADD COLUMN "dose_unit" varchar(20),
        ADD COLUMN "route" varchar(20),
        ADD COLUMN "frequency_hours" numeric(5, 2),
        ADD COLUMN "duration_days" integer,
        ADD CONSTRAINT "chk_prescription_lines_dose" CHECK ("dose_amount" IS NULL OR "dose_amount" > 0),
        ADD CONSTRAINT "chk_prescription_lines_frequency" CHECK ("frequency_hours" IS NULL OR "frequency_hours" BETWEEN 0.25 AND 168),
        ADD CONSTRAINT "chk_prescription_lines_duration" CHECK ("duration_days" IS NULL OR "duration_days" BETWEEN 1 AND 365),
        ADD CONSTRAINT "chk_prescription_lines_route" CHECK ("route" IS NULL OR "route" IN (
          'oral', 'sublingual', 'intravenosa', 'intramuscular', 'subcutanea', 'topica', 'transdermica', 'inhalada',
          'nasal', 'oftalmica', 'otica', 'rectal', 'vaginal'
        ))
    `)
    await queryRunner.query(`
      ALTER TABLE "prescription_lines" ADD CONSTRAINT "chk_prescription_lines_structured" CHECK (
        "dose_amount" IS NOT NULL AND "dose_unit" IS NOT NULL AND "route" IS NOT NULL
        AND "frequency_hours" IS NOT NULL AND "duration_days" IS NOT NULL
      ) NOT VALID
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "prescription_lines"
        DROP CONSTRAINT IF EXISTS "chk_prescription_lines_structured",
        DROP CONSTRAINT IF EXISTS "chk_prescription_lines_route",
        DROP CONSTRAINT IF EXISTS "chk_prescription_lines_duration",
        DROP CONSTRAINT IF EXISTS "chk_prescription_lines_frequency",
        DROP CONSTRAINT IF EXISTS "chk_prescription_lines_dose",
        DROP COLUMN "duration_days", DROP COLUMN "frequency_hours", DROP COLUMN "route", DROP COLUMN "dose_unit", DROP COLUMN "dose_amount"
    `)
    await queryRunner.query(`
      ALTER TABLE "medications"
        DROP CONSTRAINT IF EXISTS "chk_medications_max_daily_dose", DROP COLUMN "max_daily_dose", DROP COLUMN "dose_unit"
    `)
  }
}
