/**
 * Seed integral del HIS: puebla una base migrada con un hospital de demostración coherente.
 *
 *   npm run seed
 *
 * - Conecta como el rol de la API (DB_USER, p. ej. `hospital_app`, sin BYPASSRLS) y aplica el mismo contexto RLS
 *   que `applyRlsContext` (`app.tenant_id`, `app.user_id`, `app.facility_id`, `app.is_platform`).
 * - Idempotente: UUID deterministas + inserción solo si la fila no existe. Re-ejecutarlo no duplica nada
 *   ni consume consecutivos.
 * - Todo el contenido del tenant se escribe en una sola transacción: o queda completo o no queda nada.
 */
import 'reflect-metadata'
import 'dotenv/config'
import { Client } from 'pg'
import { SeedContext } from './lib/seed-context'
import { createState } from './lib/state'
import { seedEmployees, seedOrganization, seedPlatform, seedStaff } from './sections/01-organization'
import { seedContactChannels, seedDirectory, seedLabCatalog, seedMedications, seedPayers } from './sections/02-catalogs'
import { seedAllergies, seedBackgrounds, seedPatients } from './sections/03-patients'
import { seedCare } from './sections/04-care'
import { seedAuthorizations, seedBilling, seedClaims, seedPharmacyStock, seedReceivables } from './sections/05-revenue'
import { seedAuditTrail, seedEngagementNotifications, seedPqrs } from './sections/06-engagement'

/** Tablas que el seed no llena a propósito (y por qué). */
const INTENTIONALLY_EMPTY: Record<string, string> = {
  attachments: 'adjuntos de órdenes: requieren un archivo físico en el almacenamiento (Cloudinary)',
  patient_documents: 'documentos del paciente: requieren un archivo físico en el almacenamiento (Cloudinary)',
  refresh_tokens: 'sesiones: se crean al iniciar sesión',
  audit_anchors: 'anclajes de la cadena de auditoría: los publica el job programado',
  migrations: 'control de TypeORM'
}

async function main(): Promise<void> {
  const db = new Client({
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    application_name: 'hospital-seed'
  })
  await db.connect()
  const ctx = new SeedContext(db)
  const state = createState()
  const startedAt = Date.now()

  try {
    const [{ count }] = await ctx.query<{ count: string }>('SELECT count(*) FROM "permissions"').catch(() => [{ count: '0' }])
    if (Number(count) === 0) throw new Error('La base no está migrada (catálogo de permisos vacío). Ejecuta primero: npm run migration:run')
    const [role] = await ctx.query<{ rolbypassrls: boolean; rolsuper: boolean }>('SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user')
    log(`Conectado como "${process.env.DB_USER}" (${role?.rolsuper || role?.rolbypassrls ? 'omite RLS' : 'sujeto a RLS'})`)

    // 1. Contexto de plataforma: alta del tenant (política tenants_insert).
    await ctx.transaction({ isPlatform: true }, () => seedPlatform(ctx, state))
    log(`Plataforma y tenant listos (${state.tenantId})`)

    // 2. Contexto del tenant: todo lo demás, en una única transacción.
    await ctx.transaction({ tenantId: state.tenantId, userId: state.platformUserId }, async () => {
      await step('Organización: sedes, departamentos y roles', () => seedOrganization(ctx, state))
      await step('Personal: usuarios, membresías, roles y sedes', () => seedStaff(ctx, state))
      await ctx.setRls({ tenantId: state.tenantId, userId: state.users.admin, facilityId: state.facilities.PRINCIPAL })
      await step('Talento humano: empleados y novedades', () => seedEmployees(ctx, state))
      await step('Directorio médico y agendas', () => seedDirectory(ctx, state))
      await step('Pagadores, convenios y tarifas', () => seedPayers(ctx, state))
      await step('Catálogo de medicamentos', () => seedMedications(ctx, state))
      await step('Catálogo de laboratorio', () => seedLabCatalog(ctx, state))
      await step('Canales de contacto', () => seedContactChannels(ctx, state))
      await step('Pacientes, portal y coberturas', () => seedPatients(ctx, state))
      await step('Alergias', () => seedAllergies(ctx, state))
      await step('Antecedentes clínicos', () => seedBackgrounds(ctx, state))
      await step('Flujo asistencial completo', () => seedCare(ctx, state))
      await step('Inventario y kárdex de farmacia', () => seedPharmacyStock(ctx, state))
      await step('Facturación y pagos', () => seedBilling(ctx, state))
      await step('Autorizaciones de servicios', () => seedAuthorizations(ctx, state))
      await step('Radicación y glosas', () => seedClaims(ctx, state))
      await step('Cartera: acuerdos y gestión de cobro', () => seedReceivables(ctx, state))
      await step('PQRS', () => seedPqrs(ctx, state))
      await step('Notificaciones', () => seedEngagementNotifications(ctx, state))
      await step('Auditoría y eventos de seguridad', () => seedAuditTrail(ctx, state))
    })

    printSummary(ctx)
    await printCoverage(ctx, state.tenantId)
    printCredentials(state.credentials)
    log(`Seed completado en ${((Date.now() - startedAt) / 1000).toFixed(1)} s`)
  } finally {
    await db.end()
  }
}

async function step(label: string, work: () => Promise<void>): Promise<void> {
  const started = Date.now()
  await work()
  log(`✔ ${label} (${Date.now() - started} ms)`)
}

function log(message: string): void {
  console.log(`[seed] ${message}`)
}

function printSummary(ctx: SeedContext): void {
  const tables = [...new Set([...Object.keys(ctx.created), ...Object.keys(ctx.existing)])].sort()
  console.log('\nFilas por tabla (creadas en esta ejecución / ya existentes):')
  console.table(Object.fromEntries(tables.map(table => [table, { creadas: ctx.created[table] ?? 0, existentes: ctx.existing[table] ?? 0 }])))
}

/** Verifica que no quede ninguna tabla del esquema vacía salvo las omitidas a propósito. */
async function printCoverage(ctx: SeedContext, tenantId: string): Promise<void> {
  const tables = await ctx.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
  )
  const empty: string[] = []
  await ctx.transaction({ tenantId }, async () => {
    for (const { table_name } of tables) {
      const [{ exists }] = await ctx.query<{ exists: boolean }>(`SELECT EXISTS (SELECT 1 FROM "${table_name}") AS exists`)
      if (!exists) empty.push(table_name)
    }
  })
  const unexpected = empty.filter(table => !INTENTIONALLY_EMPTY[table])
  console.log(`\nCobertura: ${tables.length - empty.length}/${tables.length} tablas con datos.`)
  for (const table of empty.filter(table => INTENTIONALLY_EMPTY[table])) console.log(`  · ${table} vacía a propósito: ${INTENTIONALLY_EMPTY[table]}`)
  if (unexpected.length) console.warn(`  ⚠ Tablas vacías no previstas: ${unexpected.join(', ')}`)
}

function printCredentials(credentials: Array<{ role: string; email: string; password: string; scope: string }>): void {
  console.log('\nCredenciales de prueba:')
  console.table(credentials.map(item => ({ rol: item.role, correo: item.email, contraseña: item.password, alcance: item.scope })))
  console.log('Usuario invitado sin activar: nuevo.medico@sanrafael.test (debe aceptar la invitación; no tiene contraseña utilizable).')
}

main().catch(error => {
  console.error('\n[seed] Falló; la transacción del tenant se revirtió por completo.')
  console.error(error)
  process.exit(1)
})
