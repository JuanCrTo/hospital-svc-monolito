import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { ShiftAssignmentController } from './controllers/shift-assignment.controller'
import { ShiftPeriodController } from './controllers/shift-period.controller'
import { ShiftReportController } from './controllers/shift-report.controller'
import { ShiftSwapController } from './controllers/shift-swap.controller'
import { ShiftTemplateController } from './controllers/shift-template.controller'
import { ShiftAssignmentService } from './services/shift-assignment.service'
import { ShiftPeriodService } from './services/shift-period.service'
import { ShiftReportService } from './services/shift-report.service'
import { ShiftSettingsService } from './services/shift-settings.service'
import { ShiftSwapService } from './services/shift-swap.service'
import { ShiftTemplateService } from './services/shift-template.service'

/** Turnos del personal: plantillas, programación, publicación, intercambios, cobertura y horas trabajadas. */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [ShiftTemplateController, ShiftAssignmentController, ShiftPeriodController, ShiftSwapController, ShiftReportController],
  providers: [ShiftTemplateService, ShiftAssignmentService, ShiftPeriodService, ShiftSwapService, ShiftSettingsService, ShiftReportService],
  exports: [ShiftReportService]
})
export class ShiftModule {}
