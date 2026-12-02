import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Fase 1 · punto 3 (auditoría):
 * - audit_logs y security_events encadenados con hash SHA-256 (por hospital / cadena "security"):
 *   borrar, alterar o reordenar un registro rompe la cadena y `audit_chain_verify` lo detecta.
 * - TRUNCATE bloqueado por trigger y sin privilegios UPDATE/DELETE/TRUNCATE para hospital_app.
 * - security_events: eventos de autenticación, que no siempre tienen hospital (login fallido,
 *   "olvidé mi contraseña", reutilización de refresh token...). Sirve también para limitar intentos.
 */
export class AuditIntegrityAndSecurityEvents20261114170000 implements MigrationInterface {
  name = 'AuditIntegrityAndSecurityEvents20261114170000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Cadena de hashes ───────────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "audit_logs"
        ADD COLUMN "chain_key" varchar(64),
        ADD COLUMN "chain_seq" bigint,
        ADD COLUMN "prev_hash" char(64),
        ADD COLUMN "row_hash" char(64)
    `)

    await queryRunner.query(`
      CREATE TABLE "security_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "event_type" varchar(50) NOT NULL,
        "outcome" varchar(10) NOT NULL,
        "user_id" uuid,
        "email" varchar(320),
        "tenant_id" uuid,
        "ip" varchar(64),
        "user_agent" varchar(300),
        "request_id" uuid,
        "details" jsonb,
        "occurred_at" timestamptz NOT NULL DEFAULT now(),
        "chain_key" varchar(64),
        "chain_seq" bigint,
        "prev_hash" char(64),
        "row_hash" char(64),
        CONSTRAINT "chk_security_events_outcome" CHECK ("outcome" IN ('success', 'failure', 'blocked')),
        CONSTRAINT "chk_security_events_type" CHECK ("event_type" IN (
          'sign_in', 'refresh', 'refresh_reuse', 'logout', 'context_switch',
          'password_reset_request', 'password_reset_confirm', 'invitation_accept'
        ))
      )
    `)
    // Sin FK a users/tenants: el historial de seguridad debe sobrevivir a cualquier borrado.
    await queryRunner.query('CREATE INDEX "idx_security_events_email" ON "security_events" ("email", "event_type", "occurred_at")')
    await queryRunner.query('CREATE INDEX "idx_security_events_ip" ON "security_events" ("ip", "event_type", "occurred_at")')
    await queryRunner.query('CREATE INDEX "idx_security_events_user" ON "security_events" ("user_id", "occurred_at")')
    await queryRunner.query('CREATE INDEX "idx_security_events_tenant" ON "security_events" ("tenant_id", "occurred_at")')

    await queryRunner.query(`
      CREATE FUNCTION audit_row_hash(prev text, payload jsonb) RETURNS char(64)
      LANGUAGE sql STABLE AS $$
        SELECT encode(sha256(convert_to(coalesce(prev, '') || (payload - 'row_hash' - 'prev_hash')::text, 'UTF8')), 'hex')
      $$
    `)

    // SECURITY DEFINER (dueño de la tabla) para leer el último eslabón de la cadena sin depender de RLS.
    await queryRunner.query(`
      CREATE FUNCTION audit_chain_link() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" = 'UTC' AS $$
      DECLARE
        last_seq bigint;
        last_hash text;
      BEGIN
        IF TG_TABLE_NAME = 'audit_logs' THEN
          NEW.chain_key := coalesce(NEW.tenant_id::text, 'platform');
        ELSE
          NEW.chain_key := 'security';
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended(TG_TABLE_NAME || ':' || NEW.chain_key, 0));
        EXECUTE format('SELECT chain_seq, row_hash FROM %I WHERE chain_key = $1 ORDER BY chain_seq DESC LIMIT 1', TG_TABLE_NAME)
          INTO last_seq, last_hash USING NEW.chain_key;
        NEW.chain_seq := coalesce(last_seq, 0) + 1;
        NEW.prev_hash := last_hash;
        NEW.row_hash := NULL;
        NEW.row_hash := audit_row_hash(last_hash, to_jsonb(NEW));
        RETURN NEW;
      END
      $$
    `)

    // Verificación (SECURITY INVOKER: un hospital solo puede recorrer su propia cadena por RLS).
    await queryRunner.query(`
      CREATE FUNCTION audit_chain_verify(p_table text, p_chain_key text)
      RETURNS TABLE (checked bigint, first_broken_seq bigint, last_hash char(64))
      LANGUAGE plpgsql STABLE SET "TimeZone" = 'UTC' AS $$
      DECLARE
        r record;
        prev text := NULL;
        expected bigint := 1;
      BEGIN
        IF p_table NOT IN ('audit_logs', 'security_events') THEN
          RAISE EXCEPTION 'Unsupported table %', p_table;
        END IF;
        checked := 0;
        FOR r IN EXECUTE format(
          'SELECT to_jsonb(t) AS payload, t.chain_seq, t.prev_hash, t.row_hash FROM %I t WHERE t.chain_key = $1 ORDER BY t.chain_seq',
          p_table
        ) USING p_chain_key LOOP
          checked := checked + 1;
          IF r.chain_seq <> expected
             OR r.prev_hash IS DISTINCT FROM prev
             OR r.row_hash <> audit_row_hash(prev, r.payload) THEN
            first_broken_seq := r.chain_seq;
            last_hash := prev;
            RETURN NEXT;
            RETURN;
          END IF;
          prev := r.row_hash;
          expected := expected + 1;
        END LOOP;
        first_broken_seq := NULL;
        last_hash := prev;
        RETURN NEXT;
      END
      $$
    `)

    // Encadenar los registros existentes (en orden cronológico) antes de activar el trigger.
    await queryRunner.query('ALTER TABLE "audit_logs" DISABLE TRIGGER "trg_audit_logs_immutable"')
    await queryRunner.query(`
      DO $$
      DECLARE
        r record;
        prev text;
        seq bigint;
        current_key text := NULL;
      BEGIN
        SET LOCAL "TimeZone" = 'UTC';
        FOR r IN SELECT id, coalesce(tenant_id::text, 'platform') AS k FROM audit_logs ORDER BY 2, "timestamp", id LOOP
          IF current_key IS DISTINCT FROM r.k THEN
            current_key := r.k; prev := NULL; seq := 0;
          END IF;
          seq := seq + 1;
          UPDATE audit_logs SET chain_key = r.k, chain_seq = seq, prev_hash = prev, row_hash = NULL WHERE id = r.id;
          UPDATE audit_logs a SET row_hash = audit_row_hash(prev, to_jsonb(a)) WHERE a.id = r.id RETURNING a.row_hash INTO prev;
        END LOOP;
      END
      $$
    `)
    await queryRunner.query('ALTER TABLE "audit_logs" ENABLE TRIGGER "trg_audit_logs_immutable"')

    for (const table of ['audit_logs', 'security_events']) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "chain_key" SET NOT NULL, ALTER COLUMN "chain_seq" SET NOT NULL, ALTER COLUMN "row_hash" SET NOT NULL`
      )
      await queryRunner.query(`ALTER TABLE "${table}" ADD CONSTRAINT "uq_${table}_chain" UNIQUE ("chain_key", "chain_seq")`)
      await queryRunner.query(`CREATE TRIGGER "trg_${table}_chain" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION audit_chain_link()`)
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_no_truncate" BEFORE TRUNCATE ON "${table}" FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification()`
      )
    }
    await queryRunner.query(`
      CREATE TRIGGER "trg_security_events_immutable" BEFORE UPDATE OR DELETE ON "security_events"
      FOR EACH ROW EXECUTE FUNCTION prevent_modification()
    `)

    // ── Privilegios mínimos de la API ─────────────────────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs" FROM hospital_app;
          GRANT SELECT, INSERT ON "audit_logs" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "security_events" FROM hospital_app;
          GRANT SELECT, INSERT ON "security_events" TO hospital_app;
          REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM hospital_app;
          REVOKE ALL ON FUNCTION audit_chain_link() FROM PUBLIC;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_audit_logs_chain" ON "audit_logs"')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_audit_logs_no_truncate" ON "audit_logs"')
    await queryRunner.query('DROP TABLE IF EXISTS "security_events"')
    await queryRunner.query('ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "uq_audit_logs_chain"')
    await queryRunner.query(
      'ALTER TABLE "audit_logs" DROP COLUMN "chain_key", DROP COLUMN "chain_seq", DROP COLUMN "prev_hash", DROP COLUMN "row_hash"'
    )
    await queryRunner.query('DROP FUNCTION IF EXISTS audit_chain_verify(text, text)')
    await queryRunner.query('DROP FUNCTION IF EXISTS audit_chain_link()')
    await queryRunner.query('DROP FUNCTION IF EXISTS audit_row_hash(text, jsonb)')
  }
}
