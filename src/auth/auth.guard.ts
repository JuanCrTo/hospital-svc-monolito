import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import { Request } from 'express'
import { DataSource } from 'typeorm'
import { IJwtPayload } from './interfaces/jwt-payload.interface'
import { IS_PUBLIC_KEY } from '../decorators/request/public.decorator'
import { getLogContext } from '../common/logging/log-context.storage'

interface UserAccessRow {
  status: string
  is_platform_admin: boolean
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()])

    if (isPublic) {
      return true
    }

    const request = ctx.switchToHttp().getRequest()
    const token = this.extractTokenFromHeader(request)

    if (!token) {
      throw new UnauthorizedException()
    }

    let payload: IJwtPayload
    try {
      payload = await this.jwtService.verifyAsync<IJwtPayload>(token)
    } catch {
      throw new UnauthorizedException()
    }
    if (payload.tokenType && payload.tokenType !== 'access') {
      throw new UnauthorizedException()
    }

    // El JWT dura 15 min: el estado del usuario y su condición de administrador de plataforma
    // se leen SIEMPRE de la base para que un bloqueo o una degradación surtan efecto de inmediato.
    const [user]: UserAccessRow[] = await this.dataSource.query('SELECT "status", "is_platform_admin" FROM "users" WHERE "id" = $1', [payload.userId])
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException()
    }

    delete payload.iat
    delete payload.exp
    payload.isPlatformAdmin = user.is_platform_admin === true

    request['user'] = payload

    const logContext = getLogContext()
    if (logContext) {
      logContext.actorUserId = payload.userId
      logContext.tenantId = payload.tenantId ?? null
      logContext.facilityId = payload.facilityId ?? null
      // La elevación de plataforma en RLS solo la concede el guard de rutas /platform/**.
      logContext.isPlatformAdmin = false
    }

    return true
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? []
    return type === 'Bearer' ? token : undefined
  }
}
