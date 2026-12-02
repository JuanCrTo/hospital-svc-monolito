import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Costo de inventario y devoluciones (Fase 3 · 7.5–7.6), dentro del libro mayor:
 * - Cada movimiento queda valorizado (`unit_cost`): las entradas con su costo, las salidas al costo vigente del lote.
 * - El costo del lote es promedio ponderado de sus entradas; solo lo cambia el trigger (nunca un UPDATE directo).
 * - `reversal` = devolución de un paciente al MISMO lote de una dispensación: exige referencia a la prescripción y
 *   nunca puede superar lo dispensado de ese lote para esa prescripción (garantizado en BD, bajo el bloqueo del lote).
 */
export class InventoryCostAndReturns20261116110000 implements MigrationInterface {
  name = 'InventoryCostAndReturns20261116110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "inventory_items" ALTER COLUMN "unit_cost" TYPE numeric(14,4)')
    await queryRunner.query(`
      ALTER TABLE "stock_movements"
        ADD COLUMN "unit_cost" numeric(14,4),
        ADD CONSTRAINT "chk_stock_movements_unit_cost" CHECK ("unit_cost" IS NULL OR "unit_cost" >= 0)
    `)

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION stock_movement_apply() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        current_qty integer;
        current_cost numeric;
        next_qty integer;
        next_cost numeric;
        incoming_cost numeric;
        dispensed integer;
        returned integer;
      BEGIN
        SELECT "quantity_on_hand", "unit_cost" INTO current_qty, current_cost
        FROM "inventory_items" WHERE "id" = NEW."inventory_item_id" FOR UPDATE;
        IF current_qty IS NULL THEN
          RAISE EXCEPTION 'Inventory item % not found', NEW."inventory_item_id" USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."movement_type" = 'reversal' THEN
          IF NEW."reference_id" IS NULL OR NEW."quantity" <= 0 THEN
            RAISE EXCEPTION 'A return must reference the dispensed prescription and add stock' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT COALESCE(-SUM("quantity") FILTER (WHERE "movement_type" = 'dispense'), 0),
                 COALESCE(SUM("quantity") FILTER (WHERE "movement_type" = 'reversal'), 0)
          INTO dispensed, returned
          FROM "stock_movements"
          WHERE "inventory_item_id" = NEW."inventory_item_id" AND "reference_id" = NEW."reference_id";
          IF returned + NEW."quantity" > dispensed THEN
            RAISE EXCEPTION 'Cannot return % unit(s): only % dispensed from this lot (% already returned)', NEW."quantity", dispensed, returned
              USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;

        next_qty := current_qty + NEW."quantity";
        IF next_qty < 0 THEN
          RAISE EXCEPTION 'Insufficient stock: % available, % requested', current_qty, -NEW."quantity" USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."quantity" > 0 THEN
          -- Entrada: su costo (o el vigente del lote si no se informa; las devoluciones vuelven al costo del lote).
          incoming_cost := CASE WHEN NEW."movement_type" = 'reversal' THEN current_cost ELSE COALESCE(NEW."unit_cost", current_cost) END;
          next_cost := CASE
            WHEN incoming_cost IS NULL THEN current_cost
            WHEN current_cost IS NULL OR current_qty = 0 THEN incoming_cost
            ELSE round((current_qty * current_cost + NEW."quantity" * incoming_cost) / next_qty, 4)
          END;
          NEW."unit_cost" := incoming_cost;
        ELSE
          -- Salida: valorizada al costo vigente del lote.
          NEW."unit_cost" := current_cost;
          next_cost := current_cost;
        END IF;

        PERFORM set_config('app.stock_ledger', 'on', true);
        UPDATE "inventory_items" SET "quantity_on_hand" = next_qty, "unit_cost" = next_cost, "updated_at" = now()
        WHERE "id" = NEW."inventory_item_id";
        PERFORM set_config('app.stock_ledger', 'off', true);
        NEW."balance_after" := next_qty;
        RETURN NEW;
      END
      $$
    `)

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION inventory_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Inventory lots cannot be deleted' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."quantity_on_hand" <> 0 OR NEW."unit_cost" IS NOT NULL THEN
            RAISE EXCEPTION 'A lot starts at 0 and without cost; stock and cost enter only through movements' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF (NEW."quantity_on_hand" IS DISTINCT FROM OLD."quantity_on_hand" OR NEW."unit_cost" IS DISTINCT FROM OLD."unit_cost")
           AND current_setting('app.stock_ledger', true) IS DISTINCT FROM 'on' THEN
          RAISE EXCEPTION 'Stock balance and cost change only through stock movements' USING ERRCODE = 'restrict_violation';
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "chk_stock_movements_unit_cost", DROP COLUMN "unit_cost"')
    await queryRunner.query('ALTER TABLE "inventory_items" ALTER COLUMN "unit_cost" TYPE numeric(12,2)')
  }
}
