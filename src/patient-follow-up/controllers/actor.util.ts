import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { FollowUpActor } from '../interfaces/follow-up.interface'

/** Construye el actor exigiendo tenant activo. */
export function toFollowUpActor(ctx: AuthContext): FollowUpActor {
  if (!ctx.tenantId) throw new ForbiddenException('Active tenant context is required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
}
