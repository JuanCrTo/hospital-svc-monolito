import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PayrollActor } from '../interfaces/payroll.interface'

/** Actor de nómina: el hospital siempre sale del contexto autenticado. */
export function toPayrollActor(ctx: AuthContext): PayrollActor {
  if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId ?? null }
}
