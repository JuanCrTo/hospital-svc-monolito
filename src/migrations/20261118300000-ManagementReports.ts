import { MigrationInterface, QueryRunner } from 'typeorm'

const PERMISSIONS: Array<[string, string]> = [
  ['report:read', 'Consultar reportes gerenciales asistenciales, logísticos y de talento humano, y exportarlos (lecturas auditadas)'],
  [
    'report:financial',
    'Ver cifras de dinero en los reportes gerenciales: facturación, recaudo, cartera, glosas, valorización, costo laboral y salarios'
  ]
]

/** Índices para las consultas agregadas por rango de fechas y sede; los reportes no tienen tablas propias. */
const INDEXES: Array<[string, string]> = [
  ['idx_rep_invoices_issued', `ON "invoices" ("tenant_id", "facility_id", "issued_at") WHERE "status" <> 'draft' AND "status" <> 'void'`],
  ['idx_rep_invoices_open', `ON "invoices" ("tenant_id", "facility_id", "due_date") WHERE "balance" > 0 AND "status" IN ('issued','partially_paid')`],
  ['idx_rep_payments_paid', `ON "payments" ("tenant_id", "paid_at") WHERE "status" = 'approved'`],
  ['idx_rep_glosas_notified', `ON "claim_glosas" ("tenant_id", "notified_at")`],
  ['idx_rep_lab_specimens_processed', `ON "lab_specimens" ("tenant_id", "facility_id", "processed_at") WHERE "status" = 'procesada'`],
  ['idx_rep_movements_dispense', `ON "stock_movements" ("tenant_id", "facility_id", "created_at") WHERE "movement_type" = 'dispense'`],
  ['idx_rep_inventory_expiry', `ON "inventory_items" ("tenant_id", "facility_id", "expires_on") WHERE "quantity_on_hand" > 0`],
  ['idx_rep_bed_assignments_assigned', `ON "bed_assignments" ("tenant_id", "facility_id", "assigned_at")`],
  ['idx_rep_payroll_periods_dates', `ON "payroll_periods" ("tenant_id", "period_start", "period_end")`]
]

export class ManagementReports20261118300000 implements MigrationInterface {
  name = 'ManagementReports20261118300000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, def] of INDEXES) await queryRunner.query(`CREATE INDEX IF NOT EXISTS "${name}" ${def}`)
    const values = PERMISSIONS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([c]) => c)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      codes
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    for (const [name] of INDEXES) await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`)
  }
}
