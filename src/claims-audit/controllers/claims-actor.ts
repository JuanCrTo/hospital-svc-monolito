import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ClaimsActor } from '../interfaces/claims-audit.interface'

/** Construye el actor desde el contexto autenticado (tenant obligatorio). */
export function toClaimsActor(ctx: AuthContext): ClaimsActor {
  if (!ctx.tenantId) throw new ForbiddenException('An active tenant context is required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId ?? null }
}
