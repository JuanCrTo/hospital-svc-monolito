/**
 * Sincroniza los roles de los hospitales existentes con las plantillas actuales (permisos nuevos tras una migración).
 *
 *   npm run iam:sync-roles -- --all --dry-run          # solo muestra qué cambiaría
 *   npm run iam:sync-roles -- --all                    # aplica a todos los hospitales activos con plantillas instaladas
 *   npm run iam:sync-roles -- <tenantId> [<tenantId>]  # solo esos hospitales
 *
 * Por hospital hace dos cosas (solo toca lo que difiere; sin diferencias no cambia nada ni cierra sesiones), con los mismos servicios de la API (RLS, separación de funciones y auditoría incluidas):
 *   1. `RoleTemplateService.apply({ syncPermissions: true })`: crea las plantillas que falten y deja los roles estándar
 *      con EXACTAMENTE los permisos de la plantilla (los permisos añadidos a mano a un rol estándar se reemplazan).
 *   2. `TenantAdminService.ensureRole`: completa `tenant_admin` con todos los permisos administrativos actuales.
 *
 * Con `--all` se omiten los hospitales sin ningún rol de plantilla (p. ej. de pruebas); para instalarlas ahí, indica su id.
 * Conecta como el rol de la API (DB_USER). Ejecuta las migraciones antes (`npm run migration:run`): sin ellas faltan permisos.
 * Quienes tengan esos roles recibirán «Permissions changed» y deberán iniciar sesión de nuevo.
 */
import 'reflect-metadata'
import 'dotenv/config'
import { DataSource } from 'typeorm'
import { buildTypeOrmOptions } from 'src/typeorm-config/typeorm.config'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { AuditLog } from 'src/common/logging/audit/audit-log.entity'
import { logContextStorage } from 'src/common/logging/log-context.storage'
import { RlsService } from 'src/common/rls/rls.service'
import { SeparationOfDutiesService } from 'src/iam/separation-of-duties.service'
import { TenantAdminService } from 'src/iam/tenant-admin.service'
import { NON_ADMIN_PERMISSIONS } from 'src/iam/constants/system-roles.constants'
import { RoleTemplateService } from 'src/iam/role-templates/role-template.service'
import { ROLE_TEMPLATES } from 'src/iam/role-templates/role-templates.constants'

interface TenantRow {
  id: string
  name: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const inPlatformContext = <T>(tenantId: string, work: () => Promise<T>): Promise<T> =>
  logContextStorage.run({ tenantId, isPlatformAdmin: true } as never, work)

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const all = args.includes('--all')
  const ids = args.filter(arg => !arg.startsWith('--'))
  const unknownFlags = args.filter(arg => arg.startsWith('--') && !['--dry-run', '--all'].includes(arg))
  if (unknownFlags.length > 0) throw new Error(`Opción desconocida: ${unknownFlags.join(', ')}`)
  if (ids.some(id => !UUID.test(id))) throw new Error('Cada hospital se indica con su UUID')
  if (all === (ids.length > 0)) throw new Error('Indica --all o uno o más tenantId (no ambos)')

  const ds = new DataSource({ ...buildTypeOrmOptions(key => process.env[key]), extra: { max: 4 } } as never)
  await ds.initialize()
  new RlsService(ds).onModuleInit()
  const audit = new AuditService(ds.getRepository(AuditLog), ds)
  const templates = new RoleTemplateService(ds, null as never, new SeparationOfDutiesService(ds), audit)
  const tenantAdmin = new TenantAdminService(ds, audit)
  const templateCodes = ROLE_TEMPLATES.map(template => template.code)

  try {
    const tenants: TenantRow[] = await inPlatformContext('', () =>
      ds.query(
        `SELECT t."id", t."name" FROM "tenants" t
          WHERE t."status" = 'active' AND ($1::uuid[] IS NULL OR t."id" = ANY($1::uuid[]))
            AND ($2::boolean = false OR EXISTS (SELECT 1 FROM "roles" r WHERE r."tenant_id" = t."id" AND r."code" = ANY($3::text[])))
          ORDER BY t."name"`,
        [all ? null : ids, all, templateCodes]
      )
    )
    if (!all) {
      const missing = ids.filter(id => !tenants.some(tenant => tenant.id === id))
      if (missing.length > 0) throw new Error(`Hospital no encontrado o inactivo: ${missing.join(', ')}`)
    }
    if (tenants.length === 0) console.log('Ningún hospital que sincronizar.')

    let failures = 0
    for (const tenant of tenants) {
      const label = `${tenant.name} (${tenant.id})`
      try {
        await inPlatformContext(tenant.id, async () => {
          if (dryRun) {
            const state = await templates.list(tenant.id)
            const missing = state.filter(item => !item.installed).map(item => item.code)
            const outOfSync = state.filter(item => item.installed && !item.inSync).map(item => item.code)
            const [{ n }] = await ds.query(
              `SELECT count(*)::int AS n FROM "permissions" p WHERE p."code" <> ALL($2::text[])
                 AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp JOIN "roles" r ON r."id" = rp."role_id"
                                  WHERE r."tenant_id" = $1 AND r."code" = 'tenant_admin' AND rp."permission_id" = p."id")`,
              [tenant.id, NON_ADMIN_PERMISSIONS]
            )
            console.log(`[simulación] ${label}: crearía ${missing.length} plantillas${missing.length ? ` (${missing.join(', ')})` : ''}; ` +
              `resincronizaría ${outOfSync.length} roles${outOfSync.length ? ` (${outOfSync.join(', ')})` : ''}; tenant_admin recibiría ${n} permisos`)
            return
          }
          // Solo las plantillas que faltan o difieren: reaplicar las demás subiría la versión de permisos de todos los miembros.
          const pending = (await templates.list(tenant.id)).filter(item => !item.installed || !item.inSync).map(item => item.code)
          const result = pending.length > 0 ? await templates.apply(null, tenant.id, { codes: pending, syncPermissions: true }) : { created: [], updated: [], skipped: [] }
          const admin = await ds.transaction(async manager => {
            const [{ n }] = await manager.query(
              `SELECT count(*)::int AS n FROM "role_permissions" rp JOIN "roles" r ON r."id" = rp."role_id"
                WHERE r."tenant_id" = $1 AND r."code" = 'tenant_admin'`,
              [tenant.id]
            )
            const { permissionCount } = await tenantAdmin.ensureRole(manager, tenant.id)
            const added = Math.max(0, permissionCount - n)
            if (added > 0) {
              await audit.record(
                { action: 'UPDATE', resourceType: 'role', tenantId: tenant.id, afterSummary: { role: 'tenant_admin', syncedPermissions: permissionCount, added } },
                manager
              )
            }
            return added
          })
          console.log(`${label}: ${result.created.length} plantillas creadas, ${result.updated.length} roles sincronizados, tenant_admin +${admin} permisos`)
        })
      } catch (error) {
        failures++
        console.error(`ERROR ${label}: ${(error as Error).message}`)
      }
    }
    if (failures > 0) process.exitCode = 1
  } finally {
    await ds.destroy()
  }
}

main().catch(error => {
  console.error('ERROR', (error as Error).message ?? error)
  process.exit(1)
})
