import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { LabActor } from '../interfaces/lab.interface'

/** Construye el actor exigiendo tenant. */
export function toLabActor(ctx: AuthContext): LabActor {
  if (!ctx.tenantId) throw new ForbiddenException('An active tenant context is required')
  return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
}

/** Exige sede activa (403 si falta). */
export function requireFacility(actor: LabActor): string {
  if (!actor.facilityId) throw new ForbiddenException('An active facility context is required')
  return actor.facilityId
}
