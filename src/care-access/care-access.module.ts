import { CareReadAuditInterceptor } from './care-read-audit.interceptor'
import { Global, Module } from '@nestjs/common'
import { IamModule } from 'src/iam/iam.module'
import { LoggerModule } from 'src/common/logging/logger.module'
import { CareAccessService } from './care-access.service'
import { CareRelationshipGuard } from './care-relationship.guard'

/** Control de acceso por relación de atención (ABAC) y "solo propio"; global para usarlo en cualquier módulo clínico. */
@Global()
@Module({
  imports: [IamModule, LoggerModule],
  providers: [CareAccessService, CareRelationshipGuard, CareReadAuditInterceptor],
  exports: [CareAccessService, CareRelationshipGuard, CareReadAuditInterceptor]
})
export class CareAccessModule {}
