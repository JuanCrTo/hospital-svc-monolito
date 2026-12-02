import { MigrationInterface, QueryRunner } from 'typeorm'

const PERMISSIONS: Array<[string, string]> = [['audit:export', 'Exportar la bitácora de auditoría a CSV']]

const INDEXES: Array<[string, string]> = [
  [
    'idx_audit_logs_request_id',
    'CREATE INDEX IF NOT EXISTS "idx_audit_logs_request_id" ON "audit_logs" ("request_id") WHERE "request_id" IS NOT NULL'
  ],
  [
    'idx_audit_logs_actor_timestamp',
    'CREATE INDEX IF NOT EXISTS "idx_audit_logs_actor_timestamp" ON "audit_logs" ("actor_user_id", "timestamp" DESC, "id" DESC)'
  ],
  [
    'idx_audit_logs_tenant_timestamp_id',
    'CREATE INDEX IF NOT EXISTS "idx_audit_logs_tenant_timestamp_id" ON "audit_logs" ("tenant_id", "timestamp" DESC, "id" DESC)'
  ],
  [
    'idx_audit_logs_after_patient',
    `CREATE INDEX IF NOT EXISTS "idx_audit_logs_after_patient" ON "audit_logs" (("after_summary"->>'patientId'), "timestamp" DESC) WHERE "after_summary" ? 'patientId'`
  ],
  [
    'idx_audit_logs_tenant_action_timestamp',
    'CREATE INDEX IF NOT EXISTS "idx_audit_logs_tenant_action_timestamp" ON "audit_logs" ("tenant_id", "action", "timestamp")'
  ]
]

export class AuditTrailQuery20261114134000 implements MigrationInterface {
  name = 'AuditTrailQuery20261114134000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Permiso de exportación ─────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // Se concede a los roles que ya tienen audit:read
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT rp."role_id", p."id"
       FROM "role_permissions" rp
       JOIN "permissions" r ON r."id" = rp."permission_id" AND r."code" = 'audit:read'
       CROSS JOIN "permissions" p
       WHERE p."code" = ANY($1)
       ON CONFLICT DO NOTHING`,
      [PERMISSIONS.map(([code]) => code)]
    )

    // ── Índices de consulta ────────────────────────────────────────────────
    for (const [, sql] of INDEXES) await queryRunner.query(sql)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of [...INDEXES].reverse()) await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`)

    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      PERMISSIONS.map(([code]) => code)
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [PERMISSIONS.map(([code]) => code)])
  }
}
