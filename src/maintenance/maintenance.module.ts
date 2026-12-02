import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { MaintenanceController } from './controllers/maintenance.controller'
import { MaintenanceOrderService } from './services/maintenance-order.service'
import { MaintenancePlanService } from './services/maintenance-plan.service'
import { MaintenanceReportService } from './services/maintenance-report.service'

/** Mantenimiento preventivo y correctivo de equipos médicos: planes, órdenes, costos, historial e indicadores. */
@Module({
  imports: [LoggerModule],
  controllers: [MaintenanceController],
  providers: [MaintenancePlanService, MaintenanceOrderService, MaintenanceReportService]
})
export class MaintenanceModule {}
