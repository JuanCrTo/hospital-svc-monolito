import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/**
 * Inventario como libro mayor (Fase 3 · 7.3–7.4).
 * - El saldo de cada lote lo calcula la BD al insertar cada movimiento (trigger): saldo = suma de movimientos, siempre.
 *   Ningún UPDATE directo del saldo es posible; tampoco borrar lotes ni cambiar medicamento, lote o vencimiento.
 * - Ajustes manuales con motivo de catálogo; las bajas grandes quedan como solicitud que aprueba OTRA persona
 *   con `inventory:approve` (separación de funciones).
 */
export class InventoryLedger20261115150000 implements MigrationInterface {
  name = 'InventoryLedger20261115150000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        mismatched text;
      BEGIN
        SELECT string_agg(i."id"::text, ', ') INTO mismatched
        FROM "inventory_items" i
        WHERE i."quantity_on_hand" <> COALESCE((SELECT SUM(m."quantity") FROM "stock_movements" m WHERE m."inventory_item_id" = i."id"), 0);
        IF mismatched IS NOT NULL THEN
          RAISE EXCEPTION 'Inventory items whose balance does not match their movements: %. Reconcile them before migrating.', mismatched;
        END IF;
      END
      $$
    `)

    await queryRunner.query(`
      ALTER TABLE "stock_movements"
        ADD COLUMN "reason_code" varchar(30),
        ADD CONSTRAINT "chk_stock_movements_reason_code" CHECK ("reason_code" IS NULL OR "reason_code" IN (
          'vencimiento', 'averia', 'conteo_fisico', 'perdida', 'devolucion_proveedor', 'devolucion_paciente'
        ))
    `)

    // El saldo lo mueve SOLO este trigger: bloquea el lote, valida que no quede negativo y fija balance_after.
    await queryRunner.query(`
      CREATE FUNCTION stock_movement_apply() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        current_qty integer;
        next_qty integer;
      BEGIN
        SELECT "quantity_on_hand" INTO current_qty FROM "inventory_items" WHERE "id" = NEW."inventory_item_id" FOR UPDATE;
        IF current_qty IS NULL THEN
          RAISE EXCEPTION 'Inventory item % not found', NEW."inventory_item_id" USING ERRCODE = 'restrict_violation';
        END IF;
        next_qty := current_qty + NEW."quantity";
        IF next_qty < 0 THEN
          RAISE EXCEPTION 'Insufficient stock: % available, % requested', current_qty, -NEW."quantity" USING ERRCODE = 'restrict_violation';
        END IF;
        PERFORM set_config('app.stock_ledger', 'on', true);
        UPDATE "inventory_items" SET "quantity_on_hand" = next_qty, "updated_at" = now() WHERE "id" = NEW."inventory_item_id";
        PERFORM set_config('app.stock_ledger', 'off', true);
        NEW."balance_after" := next_qty;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_stock_movements_apply" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION stock_movement_apply()'
    )

    await queryRunner.query(`
      CREATE FUNCTION inventory_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Inventory lots cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."quantity_on_hand" <> 0 THEN
            RAISE EXCEPTION 'A lot starts at 0; stock enters only through movements' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."quantity_on_hand" IS DISTINCT FROM OLD."quantity_on_hand" AND current_setting('app.stock_ledger', true) IS DISTINCT FROM 'on' THEN
          RAISE EXCEPTION 'Stock balance changes only through stock movements' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."medication_id" IS DISTINCT FROM OLD."medication_id" OR NEW."lot_number" IS DISTINCT FROM OLD."lot_number"
           OR NEW."expires_on" IS DISTINCT FROM OLD."expires_on" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id"
           OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id" THEN
          RAISE EXCEPTION 'Lot identity (medication, lot number, expiry, facility) cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_inventory_items_guard" BEFORE INSERT OR UPDATE OR DELETE ON "inventory_items" FOR EACH ROW EXECUTE FUNCTION inventory_item_guard()'
    )

    await queryRunner.query(`
      CREATE FUNCTION inventory_ledger_mismatches()
      RETURNS TABLE (inventory_item_id uuid, quantity_on_hand integer, ledger_total bigint)
      LANGUAGE sql STABLE AS $$
        SELECT i."id", i."quantity_on_hand", COALESCE(SUM(m."quantity"), 0)
        FROM "inventory_items" i LEFT JOIN "stock_movements" m ON m."inventory_item_id" = i."id"
        GROUP BY i."id", i."quantity_on_hand"
        HAVING i."quantity_on_hand" <> COALESCE(SUM(m."quantity"), 0)
      $$
    `)

    await queryRunner.query(`
      CREATE TABLE "stock_adjustment_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "inventory_item_id" uuid NOT NULL,
        "quantity" integer NOT NULL,
        "reason_code" varchar(30) NOT NULL,
        "reason" varchar(500) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pending',
        "requested_by" uuid NOT NULL,
        "requested_at" timestamptz NOT NULL DEFAULT now(),
        "decided_by" uuid,
        "decided_at" timestamptz,
        "decision_note" varchar(500),
        "movement_id" uuid,
        CONSTRAINT "fk_stock_adjustment_requests_item" FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_stock_adjustment_requests_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_stock_adjustment_requests_movement" FOREIGN KEY ("movement_id") REFERENCES "stock_movements" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_stock_adjustment_requests_status" CHECK ("status" IN ('pending', 'approved', 'rejected')),
        CONSTRAINT "chk_stock_adjustment_requests_quantity" CHECK ("quantity" <> 0),
        CONSTRAINT "chk_stock_adjustment_requests_decided" CHECK (
          ("status" = 'pending' AND "decided_by" IS NULL) OR ("status" <> 'pending' AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL)
        ),
        CONSTRAINT "chk_stock_adjustment_requests_sod" CHECK ("decided_by" IS NULL OR "decided_by" <> "requested_by"),
        CONSTRAINT "chk_stock_adjustment_requests_applied" CHECK ("status" <> 'approved' OR "movement_id" IS NOT NULL)
      )
    `)
    await queryRunner.query('ALTER TABLE "stock_adjustment_requests" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "stock_adjustment_requests_tenant_isolation" ON "stock_adjustment_requests"
      USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
    `)
    await queryRunner.query(`
      CREATE FUNCTION stock_adjustment_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' OR OLD."status" <> 'pending' THEN
          RAISE EXCEPTION 'Decided adjustment requests cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."quantity" <> OLD."quantity" OR NEW."inventory_item_id" <> OLD."inventory_item_id" OR NEW."requested_by" <> OLD."requested_by" THEN
          RAISE EXCEPTION 'Adjustment request content cannot change' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_stock_adjustment_requests_guard" BEFORE UPDATE OR DELETE ON "stock_adjustment_requests" FOR EACH ROW EXECUTE FUNCTION stock_adjustment_request_guard()'
    )

    await queryRunner.query(
      `INSERT INTO "permissions" ("code", "description") VALUES ('inventory:approve', 'Aprobar bajas y ajustes de inventario solicitados por otra persona') ON CONFLICT ("code") DO NOTHING`
    )
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p
      WHERE r."code" IN ('pharmacist', 'tenant_admin') AND p."code" = 'inventory:approve'
      ON CONFLICT DO NOTHING
    `)
    await queryRunner.query(`
      UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
      WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id" WHERE r."code" IN ('pharmacist', 'tenant_admin'))
    `)
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "stock_adjustment_requests" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "stock_adjustment_requests" FROM hospital_app;
          REVOKE DELETE ON "inventory_items" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "stock_adjustment_requests"')
    await queryRunner.query('DROP FUNCTION IF EXISTS stock_adjustment_request_guard()')
    await queryRunner.query('DROP FUNCTION IF EXISTS inventory_ledger_mismatches()')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_inventory_items_guard" ON "inventory_items"')
    await queryRunner.query('DROP FUNCTION IF EXISTS inventory_item_guard()')
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_stock_movements_apply" ON "stock_movements"')
    await queryRunner.query('DROP FUNCTION IF EXISTS stock_movement_apply()')
    await queryRunner.query('ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "chk_stock_movements_reason_code", DROP COLUMN "reason_code"')
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'inventory:approve')`
    )
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = 'inventory:approve'`)
  }
}
