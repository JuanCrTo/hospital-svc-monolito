import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PAYROLL_PERMISSIONS as P } from '../constants/payroll.constants'
import { UpsertPayrollParametersRequestDto } from '../dto/request/payroll-parameters-request.dto'
import {
  AsOfQueryRequestDto,
  ContractQueryRequestDto,
  CreateContractRequestDto,
  CreateInputRequestDto,
  CreatePeriodRequestDto,
  ReasonRequestDto,
  SalaryChangeRequestDto,
  TerminateContractRequestDto
} from '../dto/request/payroll-request.dto'
import { EmployeeContractService } from '../services/employee-contract.service'
import { PayrollParametersService } from '../services/payroll-parameters.service'
import { PayrollPeriodService } from '../services/payroll-period.service'
import { PayrollReportService } from '../services/payroll-report.service'
import { toPayrollActor } from '../utils/payroll-actor.util'

/** Nómina y gestión básica de personal. Salarios = datos sensibles: lecturas con permiso propio y auditadas. */
@ApiTags('Payroll')
@ApiBearerAuth('JWT-auth')
@Controller('payroll')
export class PayrollController {
  constructor(
    private readonly parameters: PayrollParametersService,
    private readonly contracts: EmployeeContractService,
    private readonly periods: PayrollPeriodService,
    private readonly reports: PayrollReportService
  ) {}

  // ── Parámetros ─────────────────────────────────────────────────────────
  @Get('parameters')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Parámetros de nómina configurados (todos los años)' })
  @ApiStandardError()
  listParameters(@CurrentUser() ctx: AuthContext) {
    return this.parameters.list(toPayrollActor(ctx))
  }

  @Get('parameters/:year')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Parámetros de nómina de un año' })
  @ApiStandardError()
  getParameters(@CurrentUser() ctx: AuthContext, @Param('year', ParseIntPipe) year: number) {
    return this.parameters.find(year, toPayrollActor(ctx))
  }

  @Put('parameters/:year')
  @HttpCode(200)
  @RequirePermission(P.CONFIG)
  @ApiOperation({ summary: 'Crear o actualizar los parámetros de nómina de un año (sin valores por defecto; bloqueados tras liquidar)' })
  @ApiBody({ type: UpsertPayrollParametersRequestDto })
  @ApiStandardError()
  upsertParameters(@CurrentUser() ctx: AuthContext, @Param('year', ParseIntPipe) year: number, @Body() dto: UpsertPayrollParametersRequestDto) {
    return this.parameters.upsert(year, dto, toPayrollActor(ctx))
  }

  // ── Contratos ──────────────────────────────────────────────────────────
  @Post('contracts')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear contrato laboral (con su salario inicial)' })
  @ApiStandardError()
  createContract(@CurrentUser() ctx: AuthContext, @Body() dto: CreateContractRequestDto) {
    return this.contracts.create(dto, toPayrollActor(ctx))
  }

  @Get('contracts')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar contratos (auditado: incluye salario vigente)' })
  @ApiStandardError()
  listContracts(@CurrentUser() ctx: AuthContext, @Query() query: ContractQueryRequestDto) {
    return this.contracts.list(query.employeeId, toPayrollActor(ctx))
  }

  @Get('contracts/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de contrato con historial de salarios (auditado)' })
  @ApiStandardError()
  getContract(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.findById(id, toPayrollActor(ctx))
  }

  @Post('contracts/:id/salary-changes')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Registrar un cambio de salario como versión nueva con vigencia (no sobrescribe)' })
  @ApiStandardError()
  changeSalary(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SalaryChangeRequestDto) {
    return this.contracts.changeSalary(id, dto, toPayrollActor(ctx))
  }

  @Post('contracts/:id/terminate')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Terminar el contrato fijando su fecha de fin' })
  @ApiStandardError()
  terminate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TerminateContractRequestDto) {
    return this.contracts.terminate(id, dto, toPayrollActor(ctx))
  }

  // ── Periodos ───────────────────────────────────────────────────────────
  @Post('periods')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Crear periodo de nómina (borrador)' })
  @ApiStandardError()
  createPeriod(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePeriodRequestDto) {
    return this.periods.create(dto, toPayrollActor(ctx))
  }

  @Get('periods')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Listar periodos de nómina' })
  @ApiStandardError()
  listPeriods(@CurrentUser() ctx: AuthContext) {
    return this.periods.list(toPayrollActor(ctx))
  }

  @Get('periods/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Detalle de un periodo' })
  @ApiStandardError()
  getPeriod(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.findById(id, toPayrollActor(ctx))
  }

  @Post('periods/:id/inputs')
  @HttpCode(201)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Registrar horas extra, recargos, bonificaciones o deducciones del periodo (punto de integración con turnos)' })
  @ApiStandardError()
  addInput(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateInputRequestDto) {
    return this.periods.addInput(id, dto, toPayrollActor(ctx))
  }

  @Get('periods/:id/inputs')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Conceptos de entrada del periodo' })
  @ApiStandardError()
  listInputs(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.listInputs(id, toPayrollActor(ctx))
  }

  @Post('inputs/:id/void')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Anular un concepto de entrada (solo con el periodo en borrador)' })
  @ApiStandardError()
  voidInput(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonRequestDto) {
    return this.periods.voidInput(id, dto.reason, toPayrollActor(ctx))
  }

  @Post('periods/:id/liquidate')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Liquidar el periodo (borrador → liquidada)' })
  @ApiStandardError()
  liquidate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.liquidate(id, toPayrollActor(ctx))
  }

  @Post('periods/:id/reopen')
  @HttpCode(200)
  @RequirePermission(P.WRITE)
  @ApiOperation({ summary: 'Reabrir un periodo liquidado (no aprobado) para recalcular' })
  @ApiStandardError()
  reopen(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonRequestDto) {
    return this.periods.reopen(id, dto.reason, toPayrollActor(ctx))
  }

  @Post('periods/:id/approve')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Aprobar el periodo (distinto de quien liquidó)' })
  @ApiStandardError()
  approve(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.approve(id, toPayrollActor(ctx))
  }

  @Post('periods/:id/pay')
  @HttpCode(200)
  @RequirePermission(P.PAY)
  @ApiOperation({ summary: 'Marcar el periodo como pagado (distinto de quien aprobó)' })
  @ApiStandardError()
  pay(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.pay(id, toPayrollActor(ctx))
  }

  @Post('periods/:id/close')
  @HttpCode(200)
  @RequirePermission(P.APPROVE)
  @ApiOperation({ summary: 'Cerrar el periodo pagado (estado final inmutable)' })
  @ApiStandardError()
  close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.periods.close(id, toPayrollActor(ctx))
  }

  // ── Recibos y exportación ──────────────────────────────────────────────
  @Get('periods/:id/receipts')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Recibos del periodo (auditado)' })
  @ApiStandardError()
  listReceipts(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.listReceipts(id, toPayrollActor(ctx))
  }

  @Get('periods/:id/export')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Exportar el periodo a CSV (auditado)' })
  @ApiProduces('text/csv')
  @ApiStandardError()
  async exportPeriod(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const result = await this.reports.exportCsv(id, toPayrollActor(ctx))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="payroll-${result.number}.csv"`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Export-Rows', String(result.rows))
    res.status(200).send(result.csv)
  }

  @Get('receipts/:id')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Colilla de pago con sus líneas (auditado)' })
  @ApiStandardError()
  getReceipt(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.findReceipt(id, toPayrollActor(ctx))
  }

  // ── Autoservicio del empleado ──────────────────────────────────────────
  @Get('me/receipts')
  @RequirePermission(P.SELF)
  @ApiOperation({ summary: 'Mis colillas (solo las propias, de periodos aprobados)' })
  @ApiStandardError()
  myReceipts(@CurrentUser() ctx: AuthContext) {
    return this.reports.myReceipts(toPayrollActor(ctx))
  }

  @Get('me/receipts/:id')
  @RequirePermission(P.SELF)
  @ApiOperation({ summary: 'Una de mis colillas (404 si es de otra persona)' })
  @ApiStandardError()
  myReceipt(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.myReceipt(id, toPayrollActor(ctx))
  }

  @Get('me/vacations')
  @RequirePermission(P.SELF)
  @ApiOperation({ summary: 'Mi saldo de vacaciones' })
  @ApiStandardError()
  myVacations(@CurrentUser() ctx: AuthContext, @Query() query: AsOfQueryRequestDto) {
    return this.reports.myVacationBalance(query.asOf, toPayrollActor(ctx))
  }

  // ── Gestión básica de personal ─────────────────────────────────────────
  @Get('vacations/:employeeId')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Saldo de vacaciones de un empleado (causadas vs tomadas)' })
  @ApiStandardError()
  vacations(@CurrentUser() ctx: AuthContext, @Param('employeeId', ParseUUIDPipe) employeeId: string, @Query() query: AsOfQueryRequestDto) {
    return this.reports.vacationBalance(employeeId, query.asOf, toPayrollActor(ctx))
  }

  @Get('reports/headcount')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Plantilla activa por departamento, cargo y tipo de contrato' })
  @ApiStandardError()
  headcount(@CurrentUser() ctx: AuthContext, @Query() query: AsOfQueryRequestDto) {
    return this.reports.headcount(query.asOf, toPayrollActor(ctx))
  }

  @Get('reports/labor-cost/:periodId')
  @RequirePermission(P.READ)
  @ApiOperation({ summary: 'Costo laboral del periodo por departamento' })
  @ApiStandardError()
  laborCost(@CurrentUser() ctx: AuthContext, @Param('periodId', ParseUUIDPipe) periodId: string) {
    return this.reports.laborCost(periodId, toPayrollActor(ctx))
  }
}
