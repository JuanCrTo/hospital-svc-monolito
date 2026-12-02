import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { getLogContext } from '../logging/log-context.storage'
import { IS_PUBLIC_KEY } from '../../decorators/request/public.decorator'
import { AUTHENTICATED_ONLY_KEY } from '../../decorators/request/authenticated-only.decorator'
import { PERMISSIONS_KEY } from '../../decorators/request/require-permission.decorator'
import { AuthContext } from '../../iam/interfaces/auth-context.interface'
import { IamAccessService } from '../../iam/iam-access.service'

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessService: IamAccessService
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()])
    if (isPublic) return true

    const request = ctx.switchToHttp().getRequest()
    const token = request.user
    if (!token?.userId) {
      throw new ForbiddenException('Authentication is required')
    }

    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, [ctx.getHandler(), ctx.getClass()])
    if (authenticatedOnly) {
      // Revalida el contexto del token: si la membresía, el hospital o la sede ya no son válidos,
      // la petición continúa sin contexto de hospital (p. ej. para poder cambiar de contexto).
      let tenantId: string | null = token.tenantId ?? null
      let facilityId: string | null = token.facilityId ?? null
      let permissionsVersion: number | null = token.permissionsVersion ?? null
      if (tenantId) {
        const resolved = await this.accessService.resolve(token.userId, tenantId, facilityId)
        if (!resolved || (token.permissionsVersion !== undefined && token.permissionsVersion !== resolved.membership.permissionsVersion)) {
          tenantId = null
          facilityId = null
          permissionsVersion = null
        }
      }
      request.auth = {
        userId: token.userId,
        tenantId,
        facilityId,
        permissionsVersion,
        isPlatformAdmin: token.isPlatformAdmin === true
      }
      const logContext = getLogContext()
      if (logContext) {
        logContext.tenantId = tenantId
        logContext.facilityId = facilityId
      }
      return true
    }

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()])
    if (!required || required.length === 0) {
      throw new ForbiddenException('No permission metadata defined for this route')
    }

    if (!token.tenantId) {
      throw new ForbiddenException('Active tenant context is required')
    }

    const resolved = await this.accessService.resolve(token.userId, token.tenantId, token.facilityId ?? null)
    if (!resolved) {
      throw new ForbiddenException('No active membership for this context')
    }

    if (token.permissionsVersion !== undefined && token.permissionsVersion !== resolved.membership.permissionsVersion) {
      throw new ForbiddenException('Permissions changed; sign in again')
    }

    const missing = required.filter(permission => !resolved.permissions.has(permission))
    if (missing.length > 0) {
      throw new ForbiddenException('Insufficient permissions')
    }

    const authContext: AuthContext = {
      userId: token.userId,
      tenantId: token.tenantId,
      facilityId: token.facilityId ?? null,
      permissionsVersion: resolved.membership.permissionsVersion,
      isPlatformAdmin: token.isPlatformAdmin === true
    }
    request.auth = authContext

    const logContext = getLogContext()
    if (logContext) {
      logContext.actorUserId = authContext.userId
      logContext.tenantId = authContext.tenantId
      logContext.facilityId = authContext.facilityId
      // Rutas de hospital: nunca se eleva la RLS a plataforma, aunque el usuario lo sea.
      logContext.isPlatformAdmin = false
    }

    return true
  }
}
