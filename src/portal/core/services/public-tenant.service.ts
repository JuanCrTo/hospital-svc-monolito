import { Injectable, NotFoundException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { Tenant } from 'src/tenant/model/tenant.entity'

/**
 * Resolución de tenant para endpoints públicos (sin JWT).
 * La búsqueda por slug se hace con contexto de plataforma local a la transacción y,
 * a continuación, el contexto se reduce al tenant encontrado para el resto de operaciones.
 */
@Injectable()
export class PublicTenantService {
  async enterTenantBySlug(manager: EntityManager, slug: string, userId: string | null = null): Promise<Tenant> {
    await applyRlsContext(manager, { isPlatform: true })
    const tenant = await manager.getRepository(Tenant).findOne({ where: { slug, status: 'active' } })
    if (!tenant) throw new NotFoundException('Hospital not found')

    await applyRlsContext(manager, { tenantId: tenant.id, userId, isPlatform: false })
    return tenant
  }
}
