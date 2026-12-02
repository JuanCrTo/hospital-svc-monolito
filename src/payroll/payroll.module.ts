import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { PayrollController } from './controllers/payroll.controller'
import { EmployeeContractService } from './services/employee-contract.service'
import { PayrollParametersService } from './services/payroll-parameters.service'
import { PayrollPeriodService } from './services/payroll-period.service'
import { PayrollReportService } from './services/payroll-report.service'

/**
 * Nómina y gestión básica de personal: contratos con salarios versionados, parámetros por año, periodos, liquidación,
 * colillas, vacaciones y reportes. Se apoya en la ficha de `employees` (módulo employee) sin modificarla.
 * Punto de integración con Turnos: las horas se ingresan como conceptos (`POST /payroll/periods/:id/inputs`).
 */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [PayrollController],
  providers: [PayrollParametersService, EmployeeContractService, PayrollPeriodService, PayrollReportService]
})
export class PayrollModule {}
