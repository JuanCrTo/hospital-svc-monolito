import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Procedimientos (Fase 2 · 4.7): transiciones sin "última escritura gana".
 * - `version` avanza de 1 en 1: el servicio escribe con WHERE version = la leída (409 si alguien cambió antes).
 * - `realizado` y `cancelado` son terminales: la fila queda sellada (correcciones del informe = adendas).
 * - Nunca cambian paciente, encuentro, sede, solicitante ni código CUPS; no se borra.
 */
export class ProcedureTransitionIntegrity20261115121000 implements MigrationInterface {
  name = 'ProcedureTransitionIntegrity20261115121000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "procedures" ADD COLUMN "version" integer NOT NULL DEFAULT 1')
    await queryRunner.query(`
      CREATE FUNCTION procedure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Procedures cannot be deleted (cancel them instead)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD."status" IN ('realizado', 'cancelado') THEN
          RAISE EXCEPTION 'Procedure is % and can no longer change (use an addendum)', OLD."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."encounter_id" IS DISTINCT FROM OLD."encounter_id"
           OR NEW."patient_id" IS DISTINCT FROM OLD."patient_id"
           OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by"
           OR NEW."requested_at" IS DISTINCT FROM OLD."requested_at"
           OR NEW."cups_code" IS DISTINCT FROM OLD."cups_code"
           OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
          RAISE EXCEPTION 'Procedure identity (patient, encounter, facility, requester, CUPS) cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."version" <> OLD."version" + 1 THEN
          RAISE EXCEPTION 'Procedure version must advance by one (concurrent change?)' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_procedures_guard" BEFORE UPDATE OR DELETE ON "procedures" FOR EACH ROW EXECUTE FUNCTION procedure_guard()'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_procedures_guard" ON "procedures"')
    await queryRunner.query('DROP FUNCTION IF EXISTS procedure_guard()')
    await queryRunner.query('ALTER TABLE "procedures" DROP COLUMN "version"')
  }
}
