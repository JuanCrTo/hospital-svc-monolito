import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Firma del cierre del encuentro (Fase 2 · 4.4).
 * - Cierra (firma) el profesional del encuentro. Otra persona solo con `clinical:close_any` y motivo (close_on_behalf_reason).
 * - No se cierra sin un diagnóstico principal VIGENTE (no reemplazado por una enmienda).
 * Ambas reglas las hace cumplir la BD dentro de encounter_guard; el permiso lo valida la API.
 */
export class EncounterSignature20261115130000 implements MigrationInterface {
  name = 'EncounterSignature20261115130000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "permissions" ("code", "description") VALUES ('clinical:close_any', 'Cerrar encuentros de otros profesionales (con motivo auditado)') ON CONFLICT ("code") DO NOTHING`
    )
    // Plantilla de dirección médica en hospitales existentes (las nuevas la traen desde role-templates).
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p
      WHERE r."code" = 'medical_director' AND p."code" = 'clinical:close_any'
      ON CONFLICT DO NOTHING
    `)
    await queryRunner.query(`
      UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
      WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id" WHERE r."code" = 'medical_director')
    `)

    await queryRunner.query('ALTER TABLE "encounters" ADD COLUMN "close_on_behalf_reason" varchar(500)')

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION encounter_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Encounters cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" = 'closed' THEN
          RAISE EXCEPTION 'Encounter % is closed and can no longer change (use amendments)', OLD."id" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id"
           OR NEW."provider_user_id" IS DISTINCT FROM OLD."provider_user_id"
           OR NEW."appointment_id" IS DISTINCT FROM OLD."appointment_id"
           OR NEW."opened_at" IS DISTINCT FROM OLD."opened_at"
           OR NEW."opened_by" IS DISTINCT FROM OLD."opened_by"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Encounter identity (patient, provider, facility, appointment, opening) cannot change'
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'closed' THEN
          -- Hora real del sellado: el trigger corre con la fila ya bloqueada (después de las inserciones que iban antes).
          IF NEW."closed_at" IS NOT NULL THEN
            NEW."closed_at" := clock_timestamp();
          END IF;
          IF NEW."closed_at" IS NULL OR NEW."closed_by" IS NULL THEN
            RAISE EXCEPTION 'Closing an encounter requires closed_at and closed_by' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."closed_by" <> NEW."provider_user_id" AND length(trim(coalesce(NEW."close_on_behalf_reason", ''))) < 15 THEN
            RAISE EXCEPTION 'Only the encounter provider can sign it; closing on behalf requires a reason' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM "diagnoses" d
            WHERE d."encounter_id" = NEW."id" AND d."diagnosis_type" = 'primary'
              AND NOT EXISTS (SELECT 1 FROM "diagnoses" s WHERE s."amends_diagnosis_id" = d."id")
          ) THEN
            RAISE EXCEPTION 'An encounter cannot be closed without a current primary diagnosis' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION encounter_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Encounters cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" = 'closed' THEN
          RAISE EXCEPTION 'Encounter % is closed and can no longer change (use amendments)', OLD."id" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" = 'closed' AND (NEW."closed_at" IS NULL OR NEW."closed_by" IS NULL) THEN
          RAISE EXCEPTION 'Closing an encounter requires closed_at and closed_by' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query('ALTER TABLE "encounters" DROP COLUMN "close_on_behalf_reason"')
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'clinical:close_any')`
    )
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = 'clinical:close_any'`)
  }
}
