import { ExecutionContext, ForbiddenException } from '@nestjs/common'
import { getLogContext } from '../logging/log-context.storage'

/**
 * Exige administrador de plataforma (valor ya verificado contra la base por AuthGuard) y,
 * solo entonces, eleva el contexto RLS a plataforma para esta petición.
 */
export function requirePlatformAdmin(ctx: ExecutionContext): true {
  const request = ctx.switchToHttp().getRequest<{ user?: { isPlatformAdmin?: boolean } }>()
  if (request.user?.isPlatformAdmin !== true) {
    throw new ForbiddenException('Platform administrator access required')
  }
  const logContext = getLogContext()
  if (logContext) logContext.isPlatformAdmin = true
  return true
}
