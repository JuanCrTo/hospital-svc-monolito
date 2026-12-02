import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

const PERMISSIONS: Array<[string, string]> = [
  ['purchase:read', 'Consultar solicitudes y órdenes de compra, recepciones, precios e indicadores de compras'],
  ['purchase:write', 'Crear solicitudes y órdenes de compra, anularlas y cerrarlas'],
  ['purchase:approve', 'Aprobar o rechazar órdenes de compra y configurar el tope de aprobación y los impuestos'],
  ['purchase:receive', 'Registrar la recepción de mercancía de una orden de compra']
]

/** Roles (por código) a los que se concede cada permiso al migrar; las plantillas de rol llevan lo mismo. */
const GRANTS: Record<string, string[]> = {
  tenant_admin: ['purchase:read', 'purchase:write', 'purchase:approve', 'purchase:receive'],
  pharmacist: ['purchase:read', 'purchase:write'],
  medical_director: ['purchase:read']
}

const TABLES = [
  'purchase_settings',
  'purchase_tax_rates',
  'purchase_requests',
  'purchase_request_lines',
  'purchase_orders',
  'purchase_order_lines',
  'purchase_order_approvals',
  'purchase_order_history',
  'purchase_receipts',
  'purchase_receipt_lines'
]

/**
 * Compras: solicitud → orden de compra → aprobación → recepción, con las reglas críticas en la BD:
 * - Orden solo a un proveedor ACTIVO del mismo hospital; líneas con precio unitario numeric(14,4), impuesto como instantánea de una tasa
 *   configurable (sin tasas sembradas) y subtotales/impuesto/total CALCULADOS por la BD (columnas generadas + totales de cabecera que
 *   el trigger obliga a igualar la suma de las líneas). Las líneas son inmutables.
 * - Estados por trigger; aprobación por persona distinta de quien creó la orden; sobre el tope (instantánea en la orden) exige un
 *   segundo aprobador distinto; historial de estados inmutable con motivo en anulación/cierre.
 * - Recepción: nunca más de lo pedido (trigger con bloqueo de la línea + CHECK), solo en órdenes aprobadas/parciales, receptor distinto
 *   del creador y de los aprobadores, recepciones inmutables, idempotentes por clave; las líneas de medicamento exigen lote, vencimiento
 *   y el movimiento de inventario que las respalda.
 */
export class Purchasing20261118210000 implements MigrationInterface {
  name = 'Purchasing20261118210000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql)

    // ── Configuración por hospital ─────────────────────────────────────────
    await q(`
      CREATE TABLE "purchase_settings" (
        "tenant_id" uuid PRIMARY KEY,
        "second_approval_threshold" numeric(14,2) NOT NULL,
        "updated_by" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_purchase_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_settings_user" FOREIGN KEY ("updated_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_purchase_settings_threshold" CHECK ("second_approval_threshold" >= 0)
      )
    `)
    await q(`
      CREATE TABLE "purchase_tax_rates" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(30) NOT NULL,
        "name" varchar(120) NOT NULL,
        "rate" numeric(7,4) NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_purchase_tax_rates_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_purchase_tax_rates_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_tax_rates_user" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_purchase_tax_rates_code" CHECK ("code" = upper(btrim("code")) AND length("code") > 0),
        CONSTRAINT "chk_purchase_tax_rates_name" CHECK (length(btrim("name")) > 0),
        CONSTRAINT "chk_purchase_tax_rates_rate" CHECK ("rate" >= 0 AND "rate" <= 100)
      )
    `)
    await q(`
      CREATE FUNCTION purchase_tax_rates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las tasas de impuesto no se eliminan (desactívelas)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."code" IS DISTINCT FROM OLD."code" OR NEW."rate" IS DISTINCT FROM OLD."rate" THEN
          RAISE EXCEPTION 'El código y la tasa de un impuesto no se modifican (cree otro y desactive este)' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q('CREATE TRIGGER "trg_purchase_tax_rates_guard" BEFORE UPDATE OR DELETE ON "purchase_tax_rates" FOR EACH ROW EXECUTE FUNCTION purchase_tax_rates_guard()')

    // ── Solicitudes de compra ──────────────────────────────────────────────
    await q(`
      CREATE TABLE "purchase_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pending',
        "justification" varchar(1000) NOT NULL,
        "requested_by" uuid NOT NULL,
        "status_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_purchase_requests_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "uq_purchase_requests_identity" UNIQUE ("id", "tenant_id", "facility_id"),
        CONSTRAINT "fk_purchase_requests_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_requests_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_requests_user" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_requests_status" CHECK ("status" IN ('pending','ordered','cancelled')),
        CONSTRAINT "chk_purchase_requests_justification" CHECK (length(btrim("justification")) >= 5)
      )
    `)
    await q('CREATE INDEX "idx_purchase_requests_facility_status" ON "purchase_requests" ("tenant_id", "facility_id", "status", "created_at" DESC)')
    await q(`
      CREATE TABLE "purchase_request_lines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "request_id" uuid NOT NULL,
        "line_no" smallint NOT NULL,
        "medication_id" uuid,
        "description" varchar(300),
        "unit" varchar(30),
        "quantity" integer NOT NULL,
        "notes" varchar(300),
        CONSTRAINT "uq_purchase_request_lines_no" UNIQUE ("request_id", "line_no"),
        CONSTRAINT "fk_purchase_request_lines_request" FOREIGN KEY ("request_id") REFERENCES "purchase_requests" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_request_lines_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_request_lines_medication" FOREIGN KEY ("medication_id") REFERENCES "medications" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_request_lines_item" CHECK (("medication_id" IS NULL) <> ("description" IS NULL)),
        CONSTRAINT "chk_purchase_request_lines_description" CHECK ("description" IS NULL OR length(btrim("description")) > 0),
        CONSTRAINT "chk_purchase_request_lines_quantity" CHECK ("quantity" > 0 AND "quantity" <= 100000)
      )
    `)
    await q('CREATE INDEX "idx_purchase_request_lines_request" ON "purchase_request_lines" ("request_id")')
    await q(
      'CREATE TRIGGER "trg_purchase_request_lines_immutable" BEFORE UPDATE OR DELETE ON "purchase_request_lines" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )
    await q(`
      CREATE FUNCTION purchase_request_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE req record;
      BEGIN
        SELECT "tenant_id", "status" INTO req FROM "purchase_requests" WHERE "id" = NEW."request_id";
        IF req IS NULL OR req."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La solicitud no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF req."status" <> 'pending' THEN
          RAISE EXCEPTION 'No se agregan líneas a una solicitud que ya no está pendiente' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."medication_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "medications" m WHERE m."id" = NEW."medication_id" AND m."tenant_id" = NEW."tenant_id") THEN
          RAISE EXCEPTION 'El medicamento no pertenece a este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_request_lines_guard" BEFORE INSERT ON "purchase_request_lines" FOR EACH ROW EXECUTE FUNCTION purchase_request_lines_guard()'
    )

    // ── Órdenes de compra ──────────────────────────────────────────────────
    await q(`
      CREATE TABLE "purchase_orders" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "supplier_id" uuid NOT NULL,
        "request_id" uuid,
        "status" varchar(20) NOT NULL DEFAULT 'pending_approval',
        "expected_date" date,
        "notes" varchar(1000),
        "subtotal" numeric(16,2) NOT NULL DEFAULT 0,
        "tax_total" numeric(16,2) NOT NULL DEFAULT 0,
        "total" numeric(16,2) NOT NULL DEFAULT 0,
        "second_approval_threshold" numeric(14,2) NOT NULL,
        "created_by" uuid NOT NULL,
        "status_reason" varchar(500),
        "status_changed_by" uuid,
        "status_changed_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_purchase_orders_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "uq_purchase_orders_identity" UNIQUE ("id", "tenant_id", "facility_id"),
        CONSTRAINT "fk_purchase_orders_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_orders_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_orders_supplier" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_orders_request" FOREIGN KEY ("request_id") REFERENCES "purchase_requests" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_orders_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_orders_changed_by" FOREIGN KEY ("status_changed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_orders_status" CHECK ("status" IN ('pending_approval','approved','partially_received','received','closed','cancelled')),
        CONSTRAINT "chk_purchase_orders_totals" CHECK ("subtotal" >= 0 AND "tax_total" >= 0 AND "total" = "subtotal" + "tax_total"),
        CONSTRAINT "chk_purchase_orders_threshold" CHECK ("second_approval_threshold" >= 0)
      )
    `)
    await q('CREATE INDEX "idx_purchase_orders_facility_status" ON "purchase_orders" ("tenant_id", "facility_id", "status", "created_at" DESC)')
    await q('CREATE INDEX "idx_purchase_orders_supplier" ON "purchase_orders" ("supplier_id")')
    // Una solicitud solo respalda una orden vigente (si la orden se anula, la solicitud vuelve a quedar libre).
    await q('CREATE UNIQUE INDEX "uq_purchase_orders_request_active" ON "purchase_orders" ("request_id") WHERE "request_id" IS NOT NULL AND "status" <> \'cancelled\'')

    await q(`
      CREATE TABLE "purchase_order_lines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "line_no" smallint NOT NULL,
        "request_line_id" uuid,
        "medication_id" uuid,
        "description" varchar(300),
        "unit" varchar(30),
        "quantity" integer NOT NULL,
        "unit_price" numeric(14,4) NOT NULL,
        "tax_rate_id" uuid,
        "tax_rate" numeric(7,4) NOT NULL DEFAULT 0,
        "line_subtotal" numeric(16,2) GENERATED ALWAYS AS (round("quantity" * "unit_price", 2)) STORED,
        "tax_amount" numeric(16,2) GENERATED ALWAYS AS (round(round("quantity" * "unit_price", 2) * "tax_rate" / 100, 2)) STORED,
        "line_total" numeric(16,2) GENERATED ALWAYS AS (round("quantity" * "unit_price", 2) + round(round("quantity" * "unit_price", 2) * "tax_rate" / 100, 2)) STORED,
        "received_quantity" integer NOT NULL DEFAULT 0,
        CONSTRAINT "uq_purchase_order_lines_no" UNIQUE ("order_id", "line_no"),
        CONSTRAINT "fk_purchase_order_lines_order" FOREIGN KEY ("order_id") REFERENCES "purchase_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_lines_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_lines_request_line" FOREIGN KEY ("request_line_id") REFERENCES "purchase_request_lines" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_lines_medication" FOREIGN KEY ("medication_id") REFERENCES "medications" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_lines_tax" FOREIGN KEY ("tax_rate_id") REFERENCES "purchase_tax_rates" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_order_lines_item" CHECK (("medication_id" IS NULL) <> ("description" IS NULL)),
        CONSTRAINT "chk_purchase_order_lines_description" CHECK ("description" IS NULL OR length(btrim("description")) > 0),
        CONSTRAINT "chk_purchase_order_lines_quantity" CHECK ("quantity" > 0 AND "quantity" <= 100000),
        CONSTRAINT "chk_purchase_order_lines_price" CHECK ("unit_price" >= 0 AND "unit_price" <= 1000000),
        CONSTRAINT "chk_purchase_order_lines_tax" CHECK ("tax_rate" >= 0 AND "tax_rate" <= 100),
        CONSTRAINT "chk_purchase_order_lines_received" CHECK ("received_quantity" >= 0 AND "received_quantity" <= "quantity")
      )
    `)
    await q('CREATE INDEX "idx_purchase_order_lines_order" ON "purchase_order_lines" ("order_id")')

    await q(`
      CREATE TABLE "purchase_order_approvals" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "approver_id" uuid NOT NULL,
        "decision" varchar(10) NOT NULL,
        "note" varchar(500),
        "decided_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_purchase_order_approvals_approver" UNIQUE ("order_id", "approver_id"),
        CONSTRAINT "fk_purchase_order_approvals_order" FOREIGN KEY ("order_id") REFERENCES "purchase_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_approvals_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_approvals_user" FOREIGN KEY ("approver_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_order_approvals_decision" CHECK ("decision" IN ('approve','reject'))
      )
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_order_approvals_immutable" BEFORE UPDATE OR DELETE ON "purchase_order_approvals" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    await q(`
      CREATE TABLE "purchase_order_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "from_status" varchar(20),
        "to_status" varchar(20) NOT NULL,
        "reason" varchar(500),
        "changed_by" uuid,
        "changed_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "fk_purchase_order_history_order" FOREIGN KEY ("order_id") REFERENCES "purchase_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_order_history_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT
      )
    `)
    await q('CREATE INDEX "idx_purchase_order_history_order" ON "purchase_order_history" ("order_id", "changed_at")')
    await q(
      'CREATE TRIGGER "trg_purchase_order_history_immutable" BEFORE UPDATE OR DELETE ON "purchase_order_history" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    // ── Recepciones ────────────────────────────────────────────────────────
    await q(`
      CREATE TABLE "purchase_receipts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "number" varchar(30) NOT NULL,
        "idempotency_key" varchar(100) NOT NULL,
        "request_hash" varchar(64) NOT NULL,
        "delivery_note" varchar(100),
        "notes" varchar(500),
        "received_by" uuid NOT NULL,
        "received_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "uq_purchase_receipts_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "uq_purchase_receipts_idempotency" UNIQUE ("order_id", "idempotency_key"),
        CONSTRAINT "fk_purchase_receipts_order" FOREIGN KEY ("order_id") REFERENCES "purchase_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipts_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipts_user" FOREIGN KEY ("received_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_receipts_key" CHECK (length(btrim("idempotency_key")) >= 8)
      )
    `)
    await q('CREATE INDEX "idx_purchase_receipts_order" ON "purchase_receipts" ("order_id", "received_at")')
    await q(`
      CREATE TABLE "purchase_receipt_lines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "receipt_id" uuid NOT NULL,
        "order_line_id" uuid NOT NULL,
        "quantity" integer NOT NULL,
        "lot_number" varchar(80),
        "expires_on" date,
        "unit_cost" numeric(14,4) NOT NULL,
        "inventory_item_id" uuid,
        "stock_movement_id" uuid,
        CONSTRAINT "fk_purchase_receipt_lines_receipt" FOREIGN KEY ("receipt_id") REFERENCES "purchase_receipts" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipt_lines_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipt_lines_order_line" FOREIGN KEY ("order_line_id") REFERENCES "purchase_order_lines" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipt_lines_item" FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_purchase_receipt_lines_movement" FOREIGN KEY ("stock_movement_id") REFERENCES "stock_movements" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_purchase_receipt_lines_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "chk_purchase_receipt_lines_cost" CHECK ("unit_cost" >= 0 AND "unit_cost" <= 1000000),
        CONSTRAINT "chk_purchase_receipt_lines_lot" CHECK (("lot_number" IS NULL) = ("expires_on" IS NULL))
      )
    `)
    await q('CREATE INDEX "idx_purchase_receipt_lines_receipt" ON "purchase_receipt_lines" ("receipt_id")')
    await q('CREATE INDEX "idx_purchase_receipt_lines_order_line" ON "purchase_receipt_lines" ("order_line_id")')
    await q(
      'CREATE TRIGGER "trg_purchase_receipts_immutable" BEFORE UPDATE OR DELETE ON "purchase_receipts" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )
    await q(
      'CREATE TRIGGER "trg_purchase_receipt_lines_immutable" BEFORE UPDATE OR DELETE ON "purchase_receipt_lines" FOR EACH ROW EXECUTE FUNCTION prevent_modification()'
    )

    for (const table of TABLES) {
      await q(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await q(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM}) WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }

    // ── Solicitudes: transiciones ──────────────────────────────────────────
    await q(`
      CREATE FUNCTION purchase_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las solicitudes de compra no se eliminan (anúlelas)' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'pending' THEN
            RAISE EXCEPTION 'Una solicitud nueva debe iniciar pendiente' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."number" IS DISTINCT FROM OLD."number" OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by"
           OR NEW."justification" IS DISTINCT FROM OLD."justification" THEN
          RAISE EXCEPTION 'La identidad y la justificación de la solicitud no se modifican' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF NOT (
               (OLD."status" = 'pending' AND NEW."status" IN ('ordered', 'cancelled'))
            OR (OLD."status" = 'ordered' AND NEW."status" = 'pending' AND pg_trigger_depth() > 1)
          ) THEN
            RAISE EXCEPTION 'Transición de solicitud no permitida: de % a %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" = 'cancelled' AND length(btrim(coalesce(NEW."status_reason", ''))) < 5 THEN
            RAISE EXCEPTION 'Anular una solicitud exige un motivo (mínimo 5 caracteres)' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_requests_guard" BEFORE INSERT OR UPDATE OR DELETE ON "purchase_requests" FOR EACH ROW EXECUTE FUNCTION purchase_requests_guard()'
    )

    // ── Órdenes: guardián de cabecera ──────────────────────────────────────
    await q(`
      CREATE FUNCTION purchase_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        supplier record;
        req record;
        sums record;
        approvals integer;
        required integer;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las órdenes de compra no se eliminan (anúlelas)' USING ERRCODE = 'restrict_violation';
        END IF;

        IF TG_OP = 'INSERT' THEN
          IF NEW."status" <> 'pending_approval' THEN
            RAISE EXCEPTION 'Una orden nueva debe iniciar pendiente de aprobación' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."subtotal" <> 0 OR NEW."tax_total" <> 0 OR NEW."total" <> 0 THEN
            RAISE EXCEPTION 'Los totales de la orden los calcula la base de datos a partir de sus líneas' USING ERRCODE = 'restrict_violation';
          END IF;
          SELECT s."tenant_id", s."status" INTO supplier FROM "suppliers" s WHERE s."id" = NEW."supplier_id" FOR SHARE;
          IF supplier IS NULL OR supplier."tenant_id" <> NEW."tenant_id" THEN
            RAISE EXCEPTION 'El proveedor no existe en este hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF supplier."status" <> 'active' THEN
            RAISE EXCEPTION 'Solo un proveedor activo puede recibir órdenes de compra (estado actual: %)', supplier."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."request_id" IS NOT NULL THEN
            SELECT r."tenant_id", r."facility_id", r."status" INTO req FROM "purchase_requests" r WHERE r."id" = NEW."request_id";
            IF req IS NULL OR req."tenant_id" <> NEW."tenant_id" OR req."facility_id" <> NEW."facility_id" THEN
              RAISE EXCEPTION 'La solicitud no pertenece a esta sede' USING ERRCODE = 'restrict_violation';
            END IF;
            IF req."status" <> 'ordered' THEN
              RAISE EXCEPTION 'La solicitud debe estar marcada como ordenada al crear su orden' USING ERRCODE = 'restrict_violation';
            END IF;
          END IF;
          RETURN NEW;
        END IF;

        IF NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."facility_id" IS DISTINCT FROM OLD."facility_id"
           OR NEW."number" IS DISTINCT FROM OLD."number" OR NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id"
           OR NEW."request_id" IS DISTINCT FROM OLD."request_id" OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
           OR NEW."second_approval_threshold" IS DISTINCT FROM OLD."second_approval_threshold"
           OR NEW."expected_date" IS DISTINCT FROM OLD."expected_date" OR NEW."notes" IS DISTINCT FROM OLD."notes" THEN
          RAISE EXCEPTION 'La identidad, el proveedor, el tope y las condiciones de la orden no se modifican' USING ERRCODE = 'restrict_violation';
        END IF;

        SELECT coalesce(sum("line_subtotal"), 0) AS subtotal, coalesce(sum("tax_amount"), 0) AS tax, coalesce(sum("line_total"), 0) AS total
          INTO sums FROM "purchase_order_lines" WHERE "order_id" = NEW."id";
        IF NEW."subtotal" <> sums.subtotal OR NEW."tax_total" <> sums.tax OR NEW."total" <> sums.total THEN
          RAISE EXCEPTION 'Los totales de la orden deben coincidir con la suma de sus líneas (subtotal %, impuestos %, total %)', sums.subtotal, sums.tax, sums.total
            USING ERRCODE = 'restrict_violation';
        END IF;

        IF NEW."status" IS DISTINCT FROM OLD."status" THEN
          IF NOT (
               (OLD."status" = 'pending_approval' AND NEW."status" IN ('approved', 'cancelled'))
            OR (OLD."status" = 'approved' AND NEW."status" = 'cancelled')
            OR (OLD."status" = 'approved' AND NEW."status" IN ('partially_received', 'received') AND pg_trigger_depth() > 1)
            OR (OLD."status" = 'partially_received' AND NEW."status" = 'received' AND pg_trigger_depth() > 1)
            OR (OLD."status" IN ('partially_received', 'received') AND NEW."status" = 'closed')
          ) THEN
            RAISE EXCEPTION 'Transición de orden no permitida: de % a %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" IN ('cancelled', 'closed') AND length(btrim(coalesce(NEW."status_reason", ''))) < 5 THEN
            RAISE EXCEPTION 'Anular o cerrar una orden exige un motivo (mínimo 5 caracteres)' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."status" = 'approved' THEN
            IF sums.total <= 0 AND NOT EXISTS (SELECT 1 FROM "purchase_order_lines" WHERE "order_id" = NEW."id") THEN
              RAISE EXCEPTION 'La orden no tiene líneas' USING ERRCODE = 'restrict_violation';
            END IF;
            required := CASE WHEN NEW."total" > NEW."second_approval_threshold" THEN 2 ELSE 1 END;
            SELECT count(*) INTO approvals FROM "purchase_order_approvals" WHERE "order_id" = NEW."id" AND "decision" = 'approve';
            IF approvals < required THEN
              RAISE EXCEPTION 'La orden requiere % aprobación(es) de personas distintas y tiene %', required, approvals USING ERRCODE = 'restrict_violation';
            END IF;
            SELECT s."status" INTO supplier FROM "suppliers" s WHERE s."id" = NEW."supplier_id" FOR SHARE;
            IF supplier."status" <> 'active' THEN
              RAISE EXCEPTION 'El proveedor ya no está activo; no se puede aprobar la orden' USING ERRCODE = 'restrict_violation';
            END IF;
          END IF;
          IF NEW."status" = 'cancelled' AND OLD."status" <> 'pending_approval'
             AND EXISTS (SELECT 1 FROM "purchase_receipts" WHERE "order_id" = NEW."id") THEN
            RAISE EXCEPTION 'Una orden con recepciones no se anula; ciérrela con motivo' USING ERRCODE = 'restrict_violation';
          END IF;
          NEW."status_changed_at" := clock_timestamp();
          NEW."updated_at" := now();
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_orders_guard" BEFORE INSERT OR UPDATE OR DELETE ON "purchase_orders" FOR EACH ROW EXECUTE FUNCTION purchase_orders_guard()'
    )

    await q(`
      CREATE FUNCTION purchase_orders_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR NEW."status" IS DISTINCT FROM OLD."status" THEN
          INSERT INTO "purchase_order_history" ("tenant_id", "order_id", "from_status", "to_status", "reason", "changed_by")
          VALUES (NEW."tenant_id", NEW."id", CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD."status" END, NEW."status",
                  CASE WHEN TG_OP = 'INSERT' THEN 'Creación de la orden' ELSE NEW."status_reason" END,
                  CASE WHEN TG_OP = 'INSERT' THEN NEW."created_by" ELSE NEW."status_changed_by" END);
          IF TG_OP = 'UPDATE' AND NEW."status" = 'cancelled' AND NEW."request_id" IS NOT NULL THEN
            UPDATE "purchase_requests" SET "status" = 'pending', "updated_at" = now() WHERE "id" = NEW."request_id" AND "status" = 'ordered';
          END IF;
        END IF;
        RETURN NULL;
      END
      $$
    `)
    await q('CREATE TRIGGER "trg_purchase_orders_log" AFTER INSERT OR UPDATE ON "purchase_orders" FOR EACH ROW EXECUTE FUNCTION purchase_orders_log()')

    // ── Líneas de la orden ─────────────────────────────────────────────────
    await q(`
      CREATE FUNCTION purchase_order_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        ord record;
        tax record;
        rline record;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las líneas de una orden no se eliminan' USING ERRCODE = 'restrict_violation';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          -- Solo el trigger de recepción (anidado) puede aumentar la cantidad recibida; nada más cambia.
          IF NEW."received_quantity" IS DISTINCT FROM OLD."received_quantity" AND pg_trigger_depth() < 2 THEN
            RAISE EXCEPTION 'La cantidad recibida solo la actualizan las recepciones' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."received_quantity" < OLD."received_quantity" THEN
            RAISE EXCEPTION 'La cantidad recibida no puede disminuir' USING ERRCODE = 'restrict_violation';
          END IF;
          IF (NEW."id", NEW."tenant_id", NEW."order_id", NEW."line_no", NEW."request_line_id", NEW."medication_id", NEW."description", NEW."unit",
              NEW."quantity", NEW."unit_price", NEW."tax_rate_id", NEW."tax_rate")
             IS DISTINCT FROM
             (OLD."id", OLD."tenant_id", OLD."order_id", OLD."line_no", OLD."request_line_id", OLD."medication_id", OLD."description", OLD."unit",
              OLD."quantity", OLD."unit_price", OLD."tax_rate_id", OLD."tax_rate") THEN
            RAISE EXCEPTION 'Las líneas de una orden son inmutables' USING ERRCODE = 'restrict_violation';
          END IF;
          RETURN NEW;
        END IF;

        SELECT o."tenant_id", o."status", o."request_id" INTO ord FROM "purchase_orders" o WHERE o."id" = NEW."order_id";
        IF ord IS NULL OR ord."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La orden no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF ord."status" <> 'pending_approval' THEN
          RAISE EXCEPTION 'No se agregan líneas a una orden que ya no está pendiente de aprobación' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."received_quantity" <> 0 THEN
          RAISE EXCEPTION 'Una línea nueva no puede tener cantidad recibida' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."medication_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "medications" m WHERE m."id" = NEW."medication_id" AND m."tenant_id" = NEW."tenant_id") THEN
          RAISE EXCEPTION 'El medicamento no pertenece a este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."request_line_id" IS NOT NULL THEN
          SELECT l."request_id", l."tenant_id" INTO rline FROM "purchase_request_lines" l WHERE l."id" = NEW."request_line_id";
          IF rline IS NULL OR rline."tenant_id" <> NEW."tenant_id" OR ord."request_id" IS DISTINCT FROM rline."request_id" THEN
            RAISE EXCEPTION 'La línea de solicitud no corresponde a la solicitud de esta orden' USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        IF NEW."tax_rate_id" IS NULL THEN
          IF NEW."tax_rate" <> 0 THEN
            RAISE EXCEPTION 'Una tasa de impuesto distinta de cero debe provenir de la tabla de impuestos' USING ERRCODE = 'restrict_violation';
          END IF;
        ELSE
          SELECT t."tenant_id", t."rate", t."active" INTO tax FROM "purchase_tax_rates" t WHERE t."id" = NEW."tax_rate_id";
          IF tax IS NULL OR tax."tenant_id" <> NEW."tenant_id" THEN
            RAISE EXCEPTION 'El impuesto no existe en este hospital' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NOT tax."active" THEN
            RAISE EXCEPTION 'El impuesto está inactivo' USING ERRCODE = 'restrict_violation';
          END IF;
          IF NEW."tax_rate" <> tax."rate" THEN
            RAISE EXCEPTION 'La tasa de la línea debe ser la configurada para el impuesto (%)', tax."rate" USING ERRCODE = 'restrict_violation';
          END IF;
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_order_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "purchase_order_lines" FOR EACH ROW EXECUTE FUNCTION purchase_order_lines_guard()'
    )
    await q(`
      CREATE FUNCTION purchase_order_lines_totals() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE "purchase_orders" o SET
          "subtotal" = s.subtotal, "tax_total" = s.tax, "total" = s.total
        FROM (SELECT coalesce(sum("line_subtotal"), 0) AS subtotal, coalesce(sum("tax_amount"), 0) AS tax, coalesce(sum("line_total"), 0) AS total
                FROM "purchase_order_lines" WHERE "order_id" = NEW."order_id") s
        WHERE o."id" = NEW."order_id";
        RETURN NULL;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_order_lines_totals" AFTER INSERT ON "purchase_order_lines" FOR EACH ROW EXECUTE FUNCTION purchase_order_lines_totals()'
    )

    // ── Aprobaciones ───────────────────────────────────────────────────────
    await q(`
      CREATE FUNCTION purchase_order_approvals_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE ord record;
      BEGIN
        SELECT o."tenant_id", o."status", o."created_by" INTO ord FROM "purchase_orders" o WHERE o."id" = NEW."order_id" FOR SHARE;
        IF ord IS NULL OR ord."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La orden no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        IF ord."status" <> 'pending_approval' THEN
          RAISE EXCEPTION 'La orden no está pendiente de aprobación (estado: %)', ord."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."approver_id" = ord."created_by" THEN
          RAISE EXCEPTION 'Separación de funciones: quien creó la orden no puede aprobarla ni rechazarla' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_order_approvals_guard" BEFORE INSERT ON "purchase_order_approvals" FOR EACH ROW EXECUTE FUNCTION purchase_order_approvals_guard()'
    )

    // ── Recepciones: cabecera ──────────────────────────────────────────────
    await q(`
      CREATE FUNCTION purchase_receipts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE ord record;
      BEGIN
        SELECT o."tenant_id", o."facility_id", o."status", o."created_by" INTO ord FROM "purchase_orders" o WHERE o."id" = NEW."order_id" FOR UPDATE;
        IF ord IS NULL OR ord."tenant_id" <> NEW."tenant_id" OR ord."facility_id" <> NEW."facility_id" THEN
          RAISE EXCEPTION 'La orden no existe en esta sede' USING ERRCODE = 'restrict_violation';
        END IF;
        IF ord."status" NOT IN ('approved', 'partially_received') THEN
          RAISE EXCEPTION 'Solo se recibe mercancía de órdenes aprobadas o parcialmente recibidas (estado: %)', ord."status" USING ERRCODE = 'restrict_violation';
        END IF;
        IF NEW."received_by" = ord."created_by" OR EXISTS (
          SELECT 1 FROM "purchase_order_approvals" a WHERE a."order_id" = NEW."order_id" AND a."approver_id" = NEW."received_by"
        ) THEN
          RAISE EXCEPTION 'Separación de funciones: quien creó o aprobó la orden no puede recibir la mercancía' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_receipts_guard" BEFORE INSERT ON "purchase_receipts" FOR EACH ROW EXECUTE FUNCTION purchase_receipts_guard()'
    )

    // ── Recepciones: líneas (nunca más de lo pedido) ───────────────────────
    await q(`
      CREATE FUNCTION purchase_receipt_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        rcpt record;
        oline record;
      BEGIN
        SELECT r."tenant_id", r."order_id" INTO rcpt FROM "purchase_receipts" r WHERE r."id" = NEW."receipt_id";
        IF rcpt IS NULL OR rcpt."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La recepción no existe en este hospital' USING ERRCODE = 'restrict_violation';
        END IF;
        SELECT l."order_id", l."tenant_id", l."medication_id", l."quantity", l."received_quantity" INTO oline
          FROM "purchase_order_lines" l WHERE l."id" = NEW."order_line_id" FOR UPDATE;
        IF oline IS NULL OR oline."order_id" <> rcpt."order_id" OR oline."tenant_id" <> NEW."tenant_id" THEN
          RAISE EXCEPTION 'La línea recibida no pertenece a la orden de la recepción' USING ERRCODE = 'restrict_violation';
        END IF;
        IF oline."received_quantity" + NEW."quantity" > oline."quantity" THEN
          RAISE EXCEPTION 'No se puede recibir más de lo pedido: pedido %, ya recibido %, se intenta recibir %',
            oline."quantity", oline."received_quantity", NEW."quantity" USING ERRCODE = 'restrict_violation';
        END IF;
        IF oline."medication_id" IS NOT NULL AND (NEW."lot_number" IS NULL OR NEW."inventory_item_id" IS NULL OR NEW."stock_movement_id" IS NULL) THEN
          RAISE EXCEPTION 'Los medicamentos se reciben con lote, vencimiento y su entrada al inventario' USING ERRCODE = 'restrict_violation';
        END IF;
        IF oline."medication_id" IS NULL AND (NEW."inventory_item_id" IS NOT NULL OR NEW."stock_movement_id" IS NOT NULL) THEN
          RAISE EXCEPTION 'Un ítem libre no entra al inventario de medicamentos' USING ERRCODE = 'restrict_violation';
        END IF;
        UPDATE "purchase_order_lines" SET "received_quantity" = "received_quantity" + NEW."quantity" WHERE "id" = NEW."order_line_id";
        RETURN NEW;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_receipt_lines_guard" BEFORE INSERT ON "purchase_receipt_lines" FOR EACH ROW EXECUTE FUNCTION purchase_receipt_lines_guard()'
    )
    await q(`
      CREATE FUNCTION purchase_receipt_lines_status() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        rcpt record;
        complete boolean;
      BEGIN
        SELECT r."order_id", r."received_by", r."number" INTO rcpt FROM "purchase_receipts" r WHERE r."id" = NEW."receipt_id";
        SELECT bool_and(l."received_quantity" = l."quantity") INTO complete FROM "purchase_order_lines" l WHERE l."order_id" = rcpt."order_id";
        UPDATE "purchase_orders" SET
          "status" = CASE WHEN complete THEN 'received' ELSE 'partially_received' END,
          "status_reason" = 'Recepción ' || rcpt."number",
          "status_changed_by" = rcpt."received_by"
        WHERE "id" = rcpt."order_id" AND "status" IN ('approved', 'partially_received')
          AND "status" <> CASE WHEN complete THEN 'received' ELSE 'partially_received' END;
        RETURN NULL;
      END
      $$
    `)
    await q(
      'CREATE TRIGGER "trg_purchase_receipt_lines_status" AFTER INSERT ON "purchase_receipt_lines" FOR EACH ROW EXECUTE FUNCTION purchase_receipt_lines_status()'
    )

    // ── Permisos y grants ──────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())
    for (const [roleCode, codes] of Object.entries(GRANTS)) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p WHERE r."code" = $1 AND p."code" = ANY($2) ON CONFLICT DO NOTHING`,
        [roleCode, codes]
      )
      await queryRunner.query(
        `UPDATE "memberships" SET "permissions_version" = "permissions_version" + 1
         WHERE "id" IN (SELECT mr."membership_id" FROM "membership_roles" mr JOIN "roles" r ON r."id" = mr."role_id" WHERE r."code" = $1)`,
        [roleCode]
      )
    }
    await q(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "purchase_settings", "purchase_tax_rates", "purchase_requests", "purchase_orders", "purchase_order_lines" TO hospital_app;
          GRANT SELECT, INSERT ON "purchase_request_lines", "purchase_order_approvals", "purchase_order_history", "purchase_receipts", "purchase_receipt_lines" TO hospital_app;
          REVOKE DELETE, TRUNCATE ON "purchase_settings", "purchase_tax_rates", "purchase_requests", "purchase_orders", "purchase_order_lines" FROM hospital_app;
          REVOKE UPDATE, DELETE, TRUNCATE ON "purchase_request_lines", "purchase_order_approvals", "purchase_order_history", "purchase_receipts", "purchase_receipt_lines" FROM hospital_app;
        END IF;
      END
      $$
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const codes = PERMISSIONS.map(([code]) => code)
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [codes])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [codes])
    await queryRunner.query(`DELETE FROM "tenant_sequences" WHERE "scope" IN ('purchase_request', 'purchase_order', 'purchase_receipt')`)
    for (const table of [...TABLES].reverse()) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}" CASCADE`)
    }
    for (const fn of [
      'purchase_receipt_lines_status',
      'purchase_receipt_lines_guard',
      'purchase_receipts_guard',
      'purchase_order_approvals_guard',
      'purchase_order_lines_totals',
      'purchase_order_lines_guard',
      'purchase_orders_log',
      'purchase_orders_guard',
      'purchase_requests_guard',
      'purchase_request_lines_guard',
      'purchase_tax_rates_guard'
    ]) {
      await queryRunner.query(`DROP FUNCTION IF EXISTS ${fn}()`)
    }
  }
}
