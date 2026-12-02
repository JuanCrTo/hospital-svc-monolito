import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common'
import { requirePlatformAdmin } from 'src/common/guards/platform-context.util'

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    return requirePlatformAdmin(ctx)
  }
}
