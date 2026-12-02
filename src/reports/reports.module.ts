import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { ReportController } from './controllers/report.controller'
import { ReportCareService } from './services/report-care.service'
import { ReportFinancialService } from './services/report-financial.service'
import { ReportHrService } from './services/report-hr.service'
import { ReportLogisticsService } from './services/report-logistics.service'
import { ReportScopeService } from './services/report-scope.service'
import { ReportService } from './services/report.service'

/** Reportes gerenciales de solo lectura sobre los datos existentes (sin tablas propias). */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [ReportController],
  providers: [ReportScopeService, ReportCareService, ReportFinancialService, ReportLogisticsService, ReportHrService, ReportService]
})
export class ReportsModule {}
