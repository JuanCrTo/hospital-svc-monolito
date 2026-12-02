import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ShiftActor } from '../interfaces/shift.interface'

export function toShiftActor(ctx: AuthContext): ShiftActor {
  if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
}
