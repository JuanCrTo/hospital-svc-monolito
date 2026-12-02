import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { RabbitMQModule } from 'src/rabbitmq/rabbitmq.module'
import { AdminDashboardController } from './controllers/admin-dashboard.controller'
import { AdminDashboardScopeService } from './services/admin-dashboard-scope.service'
import { AdminDashboardService } from './services/admin-dashboard.service'
import { AdminHealthService } from './services/admin-health.service'
import { AdminPeopleService } from './services/admin-people.service'
import { AdminPendingService } from './services/admin-pending.service'
import { AdminSecurityService } from './services/admin-security.service'
import { AdminUsageService } from './services/admin-usage.service'

/** Dashboard administrativo de solo lectura sobre datos existentes (sin tablas propias). */
@Module({
  imports: [LoggerModule, IamModule, RabbitMQModule],
  controllers: [AdminDashboardController],
  providers: [
    AdminDashboardScopeService,
    AdminPeopleService,
    AdminSecurityService,
    AdminPendingService,
    AdminUsageService,
    AdminHealthService,
    AdminDashboardService
  ]
})
export class AdminDashboardModule {}
