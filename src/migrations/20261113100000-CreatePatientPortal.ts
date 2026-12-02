import { MigrationInterface, QueryRunner } from 'typeorm'

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`
const PLATFORM = `current_setting('app.is_platform', true) = 'true'`

/** Tablas con columna tenant_id aisladas por RLS. */
const TENANT_TABLES = [
  'tenant_sequences',
  'notifications',
  'specialties',
  'provider_profiles',
  'invoices',
  'invoice_lines',
  'payments',
  'service_authorizations',
  'pqrs_requests',
  'pqrs_messages',
  'patient_documents',
  'contact_channels',
  'patient_emergency_contacts'
]

/** Tablas de solo inserción (sin UPDATE/DELETE). */
const APPEND_ONLY_TABLES = ['payments', 'pqrs_messages']

const PERMISSIONS: Array<[string, string]> = [
  ['portal:access', 'Acceso de autoservicio al portal del paciente'],
  ['notification:write', 'Enviar notificaciones a pacientes'],
  ['specialty:read', 'Leer especialidades'],
  ['specialty:write', 'Crear y modificar especialidades'],
  ['provider:read', 'Leer perfiles profesionales'],
  ['provider:write', 'Crear y modificar perfiles profesionales'],
  ['billing:read', 'Leer facturas'],
  ['billing:write', 'Crear, emitir y anular facturas'],
  ['payment:write', 'Registrar pagos en ventanilla'],
  ['authorization:read', 'Leer solicitudes de autorización'],
  ['authorization:write', 'Radicar y decidir autorizaciones'],
  ['pqrs:read', 'Leer PQRS'],
  ['pqrs:write', 'Gestionar y responder PQRS'],
  ['document:read', 'Leer documentos del paciente'],
  ['document:write', 'Cargar documentos del paciente'],
  ['contact:read', 'Leer canales de contacto'],
  ['contact:write', 'Administrar canales de contacto']
]

export class CreatePatientPortal20261113100000 implements MigrationInterface {
  name = 'CreatePatientPortal20261113100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Consecutivos por tenant ────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "tenant_sequences" (
        "tenant_id" uuid NOT NULL,
        "scope" varchar(40) NOT NULL,
        "period" varchar(10) NOT NULL,
        "last_value" integer NOT NULL DEFAULT 0,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_tenant_sequences" PRIMARY KEY ("tenant_id", "scope", "period"),
        CONSTRAINT "fk_tenant_sequences_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_tenant_sequences_value" CHECK ("last_value" >= 0)
      )
    `)

    // ── Notificaciones in-app ──────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "recipient_user_id" uuid NOT NULL,
        "patient_id" uuid,
        "type" varchar(30) NOT NULL,
        "title" varchar(200) NOT NULL,
        "body" varchar(2000) NOT NULL,
        "link" varchar(500),
        "priority" varchar(10) NOT NULL DEFAULT 'normal',
        "resource_type" varchar(60),
        "resource_id" uuid,
        "data" jsonb,
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_notifications_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_notifications_recipient" FOREIGN KEY ("recipient_user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_notifications_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_notifications_type" CHECK ("type" IN ('general','appointment','result','billing','payment','authorization','pqrs','document')),
        CONSTRAINT "chk_notifications_priority" CHECK ("priority" IN ('low','normal','high'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_notifications_recipient" ON "notifications" ("tenant_id", "recipient_user_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_notifications_unread" ON "notifications" ("recipient_user_id", "read_at")')

    // ── Directorio: especialidades y perfiles profesionales ────────────────
    await queryRunner.query(`
      CREATE TABLE "specialties" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(160) NOT NULL,
        "description" varchar(1000),
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_specialties_tenant_code" UNIQUE ("tenant_id", "code"),
        CONSTRAINT "fk_specialties_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_specialties_status" CHECK ("status" IN ('active','inactive'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_specialties_tenant" ON "specialties" ("tenant_id")')

    await queryRunner.query(`
      CREATE TABLE "provider_profiles" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "display_name" varchar(200) NOT NULL,
        "professional_title" varchar(120) NOT NULL,
        "license_number" varchar(60),
        "bio" varchar(2000),
        "years_of_experience" smallint,
        "languages" varchar(200),
        "photo_url" varchar(500),
        "accepts_online_booking" boolean NOT NULL DEFAULT true,
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_provider_profiles_tenant_user" UNIQUE ("tenant_id", "user_id"),
        CONSTRAINT "fk_provider_profiles_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_provider_profiles_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_provider_profiles_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_provider_profiles_experience" CHECK ("years_of_experience" IS NULL OR "years_of_experience" BETWEEN 0 AND 80)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_provider_profiles_tenant_status" ON "provider_profiles" ("tenant_id", "status")')

    await queryRunner.query(`
      CREATE TABLE "provider_specialties" (
        "provider_profile_id" uuid NOT NULL,
        "specialty_id" uuid NOT NULL,
        CONSTRAINT "pk_provider_specialties" PRIMARY KEY ("provider_profile_id", "specialty_id"),
        CONSTRAINT "fk_provider_specialties_profile" FOREIGN KEY ("provider_profile_id") REFERENCES "provider_profiles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_provider_specialties_specialty" FOREIGN KEY ("specialty_id") REFERENCES "specialties" ("id") ON DELETE RESTRICT
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_provider_specialties_specialty" ON "provider_specialties" ("specialty_id")')

    // ── Facturación y pagos ────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "invoices" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "number" varchar(30),
        "status" varchar(20) NOT NULL DEFAULT 'draft',
        "currency" char(3) NOT NULL DEFAULT 'COP',
        "subtotal" numeric(14,2) NOT NULL DEFAULT 0,
        "discount_total" numeric(14,2) NOT NULL DEFAULT 0,
        "tax_total" numeric(14,2) NOT NULL DEFAULT 0,
        "total" numeric(14,2) NOT NULL DEFAULT 0,
        "amount_paid" numeric(14,2) NOT NULL DEFAULT 0,
        "balance" numeric(14,2) NOT NULL DEFAULT 0,
        "appointment_id" uuid,
        "insurance_coverage_id" uuid,
        "notes" varchar(1000),
        "issued_at" timestamptz,
        "due_date" date,
        "paid_at" timestamptz,
        "voided_at" timestamptz,
        "voided_by" uuid,
        "void_reason" varchar(500),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_invoices_tenant_number" UNIQUE ("tenant_id", "number"),
        CONSTRAINT "fk_invoices_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_appointment" FOREIGN KEY ("appointment_id") REFERENCES "appointments" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_coverage" FOREIGN KEY ("insurance_coverage_id") REFERENCES "insurance_coverages" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_voided_by" FOREIGN KEY ("voided_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoices_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_invoices_status" CHECK ("status" IN ('draft','issued','partially_paid','paid','void')),
        CONSTRAINT "chk_invoices_amounts" CHECK ("total" >= 0 AND "amount_paid" >= 0 AND "balance" >= 0 AND "amount_paid" <= "total"),
        CONSTRAINT "chk_invoices_number_when_issued" CHECK ("status" = 'draft' OR "status" = 'void' OR "number" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_invoices_patient" ON "invoices" ("tenant_id", "patient_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_invoices_status" ON "invoices" ("tenant_id", "status")')

    await queryRunner.query(`
      CREATE TABLE "invoice_lines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        "service_code" varchar(40) NOT NULL,
        "description" varchar(255) NOT NULL,
        "quantity" integer NOT NULL,
        "unit_price" numeric(14,2) NOT NULL,
        "discount" numeric(14,2) NOT NULL DEFAULT 0,
        "tax_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "tax_amount" numeric(14,2) NOT NULL DEFAULT 0,
        "total" numeric(14,2) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_invoice_lines_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invoice_lines_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_invoice_lines_values" CHECK ("quantity" > 0 AND "unit_price" >= 0 AND "discount" >= 0 AND "tax_rate" BETWEEN 0 AND 100 AND "total" >= 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_invoice_lines_invoice" ON "invoice_lines" ("invoice_id", "position")')

    await queryRunner.query(`
      CREATE TABLE "payments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "receipt_number" varchar(30),
        "amount" numeric(14,2) NOT NULL,
        "currency" char(3) NOT NULL DEFAULT 'COP',
        "method" varchar(20) NOT NULL,
        "status" varchar(20) NOT NULL,
        "channel" varchar(20) NOT NULL,
        "reference" varchar(120),
        "failure_reason" varchar(255),
        "paid_at" timestamptz,
        "received_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_payments_tenant_receipt" UNIQUE ("tenant_id", "receipt_number"),
        CONSTRAINT "fk_payments_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payments_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payments_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payments_received_by" FOREIGN KEY ("received_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_payments_amount" CHECK ("amount" > 0),
        CONSTRAINT "chk_payments_method" CHECK ("method" IN ('cash','card','transfer','pse','insurance')),
        CONSTRAINT "chk_payments_status" CHECK ("status" IN ('pending','approved','rejected','refunded')),
        CONSTRAINT "chk_payments_channel" CHECK ("channel" IN ('front_desk','portal'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_payments_invoice" ON "payments" ("invoice_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_payments_patient" ON "payments" ("tenant_id", "patient_id", "created_at")')

    // ── Autorizaciones de servicios ────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "service_authorizations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "request_number" varchar(30) NOT NULL,
        "patient_id" uuid NOT NULL,
        "insurance_coverage_id" uuid,
        "order_id" uuid,
        "service_type" varchar(30) NOT NULL,
        "service_code" varchar(40) NOT NULL,
        "service_name" varchar(255) NOT NULL,
        "quantity" integer NOT NULL DEFAULT 1,
        "justification" varchar(2000) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'requested',
        "channel" varchar(20) NOT NULL,
        "requested_by" uuid NOT NULL,
        "reviewed_by" uuid,
        "reviewed_at" timestamptz,
        "authorization_code" varchar(60),
        "approved_quantity" integer,
        "valid_from" date,
        "valid_to" date,
        "decision_notes" varchar(1000),
        "cancelled_at" timestamptz,
        "cancel_reason" varchar(500),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_service_authorizations_tenant_number" UNIQUE ("tenant_id", "request_number"),
        CONSTRAINT "fk_service_authorizations_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_service_authorizations_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_service_authorizations_coverage" FOREIGN KEY ("insurance_coverage_id") REFERENCES "insurance_coverages" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_service_authorizations_order" FOREIGN KEY ("order_id") REFERENCES "clinical_orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_service_authorizations_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_service_authorizations_reviewed_by" FOREIGN KEY ("reviewed_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_service_authorizations_type" CHECK ("service_type" IN ('consultation','laboratory','imaging','procedure','surgery','medication','hospitalization','therapy','other')),
        CONSTRAINT "chk_service_authorizations_status" CHECK ("status" IN ('requested','in_review','approved','rejected','cancelled')),
        CONSTRAINT "chk_service_authorizations_channel" CHECK ("channel" IN ('portal','staff')),
        CONSTRAINT "chk_service_authorizations_quantity" CHECK ("quantity" > 0 AND ("approved_quantity" IS NULL OR "approved_quantity" > 0)),
        CONSTRAINT "chk_service_authorizations_validity" CHECK ("valid_from" IS NULL OR "valid_to" IS NULL OR "valid_from" <= "valid_to"),
        CONSTRAINT "chk_service_authorizations_approved" CHECK ("status" <> 'approved' OR ("authorization_code" IS NOT NULL AND "valid_to" IS NOT NULL))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_service_authorizations_patient" ON "service_authorizations" ("tenant_id", "patient_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_service_authorizations_status" ON "service_authorizations" ("tenant_id", "status")')

    // ── PQRS ───────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "pqrs_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid,
        "patient_id" uuid NOT NULL,
        "filed_number" varchar(30) NOT NULL,
        "type" varchar(20) NOT NULL,
        "channel" varchar(20) NOT NULL,
        "subject" varchar(200) NOT NULL,
        "description" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'radicada',
        "priority" varchar(10) NOT NULL DEFAULT 'normal',
        "due_date" date NOT NULL,
        "assigned_to" uuid,
        "response" text,
        "responded_at" timestamptz,
        "responded_by" uuid,
        "closed_at" timestamptz,
        "satisfaction_rating" smallint,
        "satisfaction_comment" varchar(1000),
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_pqrs_requests_tenant_number" UNIQUE ("tenant_id", "filed_number"),
        CONSTRAINT "fk_pqrs_requests_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_requests_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_requests_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_requests_assigned_to" FOREIGN KEY ("assigned_to") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_requests_responded_by" FOREIGN KEY ("responded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_requests_created_by" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_pqrs_requests_type" CHECK ("type" IN ('peticion','queja','reclamo','sugerencia','felicitacion','denuncia')),
        CONSTRAINT "chk_pqrs_requests_channel" CHECK ("channel" IN ('portal','presencial','telefono','email')),
        CONSTRAINT "chk_pqrs_requests_status" CHECK ("status" IN ('radicada','en_tramite','respondida','cerrada','anulada')),
        CONSTRAINT "chk_pqrs_requests_priority" CHECK ("priority" IN ('normal','alta')),
        CONSTRAINT "chk_pqrs_requests_rating" CHECK ("satisfaction_rating" IS NULL OR "satisfaction_rating" BETWEEN 1 AND 5)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_pqrs_requests_patient" ON "pqrs_requests" ("tenant_id", "patient_id", "created_at")')
    await queryRunner.query('CREATE INDEX "idx_pqrs_requests_status_due" ON "pqrs_requests" ("tenant_id", "status", "due_date")')

    await queryRunner.query(`
      CREATE TABLE "pqrs_messages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "pqrs_id" uuid NOT NULL,
        "author_user_id" uuid NOT NULL,
        "author_type" varchar(10) NOT NULL,
        "message" varchar(4000) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_pqrs_messages_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_messages_pqrs" FOREIGN KEY ("pqrs_id") REFERENCES "pqrs_requests" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_pqrs_messages_author" FOREIGN KEY ("author_user_id") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_pqrs_messages_author_type" CHECK ("author_type" IN ('patient','staff'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_pqrs_messages_pqrs" ON "pqrs_messages" ("pqrs_id", "created_at")')

    // ── Documentos del paciente ────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "patient_documents" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "category" varchar(30) NOT NULL,
        "title" varchar(200) NOT NULL,
        "description" varchar(1000),
        "source" varchar(10) NOT NULL,
        "original_name" varchar(255) NOT NULL,
        "mime_type" varchar(120) NOT NULL,
        "size_bytes" integer NOT NULL,
        "checksum_sha256" char(64) NOT NULL,
        "public_id" varchar(255) NOT NULL,
        "resource_type" varchar(20) NOT NULL,
        "format" varchar(20) NOT NULL,
        "uploaded_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        "deleted_by" uuid,
        CONSTRAINT "fk_patient_documents_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_documents_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_documents_uploaded_by" FOREIGN KEY ("uploaded_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_documents_deleted_by" FOREIGN KEY ("deleted_by") REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_patient_documents_category" CHECK ("category" IN ('identity','insurance_card','external_result','medical_report','referral','consent','disability_certificate','other')),
        CONSTRAINT "chk_patient_documents_source" CHECK ("source" IN ('patient','staff')),
        CONSTRAINT "chk_patient_documents_size" CHECK ("size_bytes" > 0)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_patient_documents_patient" ON "patient_documents" ("tenant_id", "patient_id", "created_at")')
    await queryRunner.query('CREATE UNIQUE INDEX "uq_patient_documents_public_id" ON "patient_documents" ("public_id")')

    // ── Contacto y emergencias ─────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "contact_channels" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "facility_id" uuid,
        "type" varchar(20) NOT NULL,
        "label" varchar(120) NOT NULL,
        "phone" varchar(40),
        "email" varchar(320),
        "address" varchar(300),
        "availability" varchar(120),
        "is_emergency" boolean NOT NULL DEFAULT false,
        "display_order" smallint NOT NULL DEFAULT 0,
        "status" varchar(20) NOT NULL DEFAULT 'active',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_contact_channels_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_contact_channels_facility" FOREIGN KEY ("facility_id") REFERENCES "facilities" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_contact_channels_type" CHECK ("type" IN ('emergency','ambulance','appointments','general','billing','pqrs','pharmacy','laboratory','whatsapp','email')),
        CONSTRAINT "chk_contact_channels_status" CHECK ("status" IN ('active','inactive')),
        CONSTRAINT "chk_contact_channels_reachable" CHECK ("phone" IS NOT NULL OR "email" IS NOT NULL)
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_contact_channels_tenant" ON "contact_channels" ("tenant_id", "status", "display_order")')

    await queryRunner.query(`
      CREATE TABLE "patient_emergency_contacts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "full_name" varchar(200) NOT NULL,
        "relationship" varchar(30) NOT NULL,
        "phone" varchar(40) NOT NULL,
        "alternate_phone" varchar(40),
        "email" varchar(320),
        "is_primary" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_patient_emergency_contacts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_patient_emergency_contacts_patient" FOREIGN KEY ("patient_id") REFERENCES "patients" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_patient_emergency_contacts_relationship" CHECK ("relationship" IN ('spouse','partner','parent','child','sibling','relative','friend','caregiver','legal_guardian','other'))
      )
    `)
    await queryRunner.query('CREATE INDEX "idx_patient_emergency_contacts_patient" ON "patient_emergency_contacts" ("tenant_id", "patient_id")')
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_patient_emergency_contacts_primary" ON "patient_emergency_contacts" ("patient_id") WHERE "is_primary" = true'
    )

    // ── Inmutabilidad ──────────────────────────────────────────────────────
    for (const table of APPEND_ONLY_TABLES) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION prevent_modification()`
      )
    }

    // ── RLS por tenant ─────────────────────────────────────────────────────
    for (const table of TENANT_TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`)
      await queryRunner.query(`
        CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING ("tenant_id" = ${TENANT} OR ${PLATFORM})
        WITH CHECK ("tenant_id" = ${TENANT} OR ${PLATFORM})
      `)
    }
    await queryRunner.query('ALTER TABLE "provider_specialties" ENABLE ROW LEVEL SECURITY')
    await queryRunner.query(`
      CREATE POLICY "provider_specialties_tenant_isolation" ON "provider_specialties"
      USING (EXISTS (SELECT 1 FROM "provider_profiles" p WHERE p."id" = "provider_specialties"."provider_profile_id" AND (p."tenant_id" = ${TENANT} OR ${PLATFORM})))
      WITH CHECK (EXISTS (SELECT 1 FROM "provider_profiles" p WHERE p."id" = "provider_specialties"."provider_profile_id" AND (p."tenant_id" = ${TENANT} OR ${PLATFORM})))
    `)

    // ── Permisos ───────────────────────────────────────────────────────────
    const values = PERMISSIONS.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', ')
    await queryRunner.query(`INSERT INTO "permissions" ("code", "description") VALUES ${values} ON CONFLICT ("code") DO NOTHING`, PERMISSIONS.flat())

    // ── Grants para el rol de aplicación (si existe) ───────────────────────
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospital_app') THEN
          GRANT SELECT, INSERT, UPDATE ON "tenant_sequences" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "notifications" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "specialties" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "provider_profiles" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "provider_specialties" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "invoices" TO hospital_app;
          GRANT SELECT, INSERT, DELETE ON "invoice_lines" TO hospital_app;
          GRANT SELECT, INSERT ON "payments" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "service_authorizations" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "pqrs_requests" TO hospital_app;
          GRANT SELECT, INSERT ON "pqrs_messages" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "patient_documents" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE ON "contact_channels" TO hospital_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON "patient_emergency_contacts" TO hospital_app;
        END IF;
      END
      $$;
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = ANY($1))`, [
      PERMISSIONS.map(([code]) => code)
    ])
    await queryRunner.query(`DELETE FROM "permissions" WHERE "code" = ANY($1)`, [PERMISSIONS.map(([code]) => code)])

    for (const table of APPEND_ONLY_TABLES) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_${table}_immutable" ON "${table}"`)
    }

    for (const table of [
      'patient_emergency_contacts',
      'contact_channels',
      'patient_documents',
      'pqrs_messages',
      'pqrs_requests',
      'service_authorizations',
      'payments',
      'invoice_lines',
      'invoices',
      'provider_specialties',
      'provider_profiles',
      'specialties',
      'notifications',
      'tenant_sequences'
    ]) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`)
    }
  }
}
