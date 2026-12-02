import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ReceivableActor } from '../interfaces/receivable.interface'

/** Actor de cartera; el tenant siempre sale del contexto autenticado. */
export function toReceivableActor(ctx: AuthContext): ReceivableActor {
  if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId ?? null }
}
