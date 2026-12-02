import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Anclaje externo de la cadena de hashes. El hash del último registro de cada cadena se publica fuera de la base
 * (archivo y/o webhook) y también se guarda en `audit_anchors`. Si alguien con acceso a la base borra o reescribe
 * los registros más recientes, la verificación contra las anclas lo detecta: (chain_key, chain_seq, row_hash)
 * deja de existir o de coincidir.
 */
export class AuditAnchors20261114180000 implements MigrationInterface {
  name = 'AuditAnchors20261114180000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audit_anchors" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "table_name" varchar(30) NOT NULL,
        "chain_key" varchar(64) NOT NULL,
        "chain_seq" bigint NOT NULL,
        "row_hash" char(64) NOT NULL,
        "anchored_at" timestamptz NOT NULL DEFAULT now(),
        "published_to" varchar(200),
        CONSTRAINT "chk_audit_anchors_table" CHECK ("table_name" IN ('audit_logs', 'security_events')),
        CONSTRAINT "uq_audit_anchors_head" UNIQUE ("table_name", "chain_key", "chain_seq")
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_audit_anchors_anchored_at" ON "audit_anchors" ("anchored_at")')
    await queryRunner.query(`
      CREATE TRIGGER "trg_audit_anchors_immutable" BEFORE UPDATE OR DELETE ON "audit_anchors"
      FOR EACH ROW EXECUTE FUNCTION prevent_modification()
    `)
    await queryRunner.query(`
      CREATE TRIGGER "trg_audit_anchors_no_truncate" BEFORE TRUNCATE ON "audit_anchors"
      FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification()
    `)

    // Cabeza actual de cada cadena. SECURITY DEFINER: lee todas las cadenas aunque la conexión no tenga hospital (RLS).
    // Solo devuelve números y hashes, nunca contenido.
    await queryRunner.query(`
      CREATE FUNCTION audit_chain_heads()
      RETURNS TABLE (table_name text, chain_key text, chain_seq bigint, row_hash char(64))
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT 'audit_logs'::text, a.chain_key::text, a.chain_seq, a.row_hash
        FROM audit_logs a
        WHERE a.chain_seq = (SELECT max(b.chain_seq) FROM audit_logs b WHERE b.chain_key = a.chain_key)
        UNION ALL
        SELECT 'security_events'::text, s.chain_key::text, s.chain_seq, s.row_hash
        FROM security_events s
        WHERE s.chain_seq = (SELECT max(t.chain_seq) FROM security_events t WHERE t.chain_key = s.chain_key)
      $$
    `)

    // Anclas que ya no coinciden con la cadena: el registro falta (borrado) o su hash cambió (reescrito).
    await queryRunner.query(`
      CREATE FUNCTION audit_anchors_verify()
      RETURNS TABLE (anchor_id uuid, table_name text, chain_key text, chain_seq bigint, anchored_at timestamptz, problem text)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT an.id, an.table_name::text, an.chain_key::text, an.chain_seq, an.anchored_at,
               CASE WHEN cur.row_hash IS NULL THEN 'missing' ELSE 'hash_mismatch' END
        FROM audit_anchors an
        LEFT JOIN LATERAL (
          SELECT l.row_hash FROM audit_logs l
          WHERE an.table_name = 'audit_logs' AND l.chain_key = an.chain_key AND l.chain_seq = an.chain_seq
          UNION ALL
          SELECT e.row_hash FROM security_events e
          WHERE an.table_name = 'security_events' AND e.chain_key = an.chain_key AND e.chain_seq = an.chain_seq
        ) cur ON true
        WHERE cur.row_hash IS DISTINCT FROM an.row_hash
      $$
    `)

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT ON "audit_anchors" TO hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "audit_anchors" FROM hospital_app;
          REVOKE ALL ON FUNCTION audit_chain_heads() FROM PUBLIC;
          REVOKE ALL ON FUNCTION audit_anchors_verify() FROM PUBLIC;
          GRANT EXECUTE ON FUNCTION audit_chain_heads() TO hospital_app;
          GRANT EXECUTE ON FUNCTION audit_anchors_verify() TO hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP FUNCTION IF EXISTS audit_anchors_verify()')
    await queryRunner.query('DROP FUNCTION IF EXISTS audit_chain_heads()')
    await queryRunner.query('DROP TABLE IF EXISTS "audit_anchors"')
  }
}
