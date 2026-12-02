import { EntityManager } from 'typeorm'

export interface RlsContext {
  tenantId?: string | null
  userId?: string | null
  facilityId?: string | null
  isPlatform?: boolean
}

const SET_LOCAL_CONTEXT_SQL = `
  SELECT set_config('app.tenant_id', $1, true),
         set_config('app.user_id', $2, true),
         set_config('app.facility_id', $3, true),
         set_config('app.is_platform', $4, true)
`

/**
 * Aplica el contexto RLS solo para la transacción actual (set_config local).
 * Útil en flujos públicos (autorregistro, canales de contacto) donde el
 * contexto del request todavía no tiene tenant.
 */
export async function applyRlsContext(manager: EntityManager, context: RlsContext): Promise<void> {
  await manager.query(SET_LOCAL_CONTEXT_SQL, [
    context.tenantId ?? '',
    context.userId ?? '',
    context.facilityId ?? '',
    context.isPlatform ? 'true' : 'false'
  ])
}
