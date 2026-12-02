import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common'
import { requirePlatformAdmin } from 'src/common/guards/platform-context.util'

/** Misma regla que PlatformAdminGuard, sin acoplar el módulo a IamModule. */
@Injectable()
export class AuditPlatformAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    return requirePlatformAdmin(ctx)
  }
}
