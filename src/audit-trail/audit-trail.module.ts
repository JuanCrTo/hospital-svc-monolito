import { Module } from '@nestjs/common'
import { ScheduleModule } from '@nestjs/schedule'
import { LoggerModule } from 'src/common/logging/logger.module'
import { AuditTrailController } from './controllers/audit-trail.controller'
import { PlatformAuditTrailController } from './controllers/platform-audit-trail.controller'
import { AuditPlatformAdminGuard } from './guards/audit-platform-admin.guard'
import { AuditAnchorService } from './services/audit-anchor.service'
import { AuditTrailService } from './services/audit-trail.service'

/** Administración › Auditoría: consulta y verificación de la bitácora (audit_logs). */
@Module({
  imports: [LoggerModule, ScheduleModule.forRoot()],
  controllers: [AuditTrailController, PlatformAuditTrailController],
  providers: [AuditTrailService, AuditAnchorService, AuditPlatformAdminGuard],
  exports: [AuditTrailService]
})
export class AuditTrailModule {}
