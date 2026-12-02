import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateShiftHolidayRequestDto, ShiftReportQueryRequestDto, UpdateShiftSettingsRequestDto } from '../dto/request/shift-settings-request.dto'
import { ShiftReportService } from '../services/shift-report.service'
import { ShiftSettingsService } from '../services/shift-settings.service'
import { toShiftActor } from '../utils/actor.util'

/** Cobertura, horas trabajadas (integración con nómina) y parámetros de turnos. */
@ApiTags('Shifts - Reports and settings')
@ApiBearerAuth('JWT-auth')
@Controller('shifts')
export class ShiftReportController {
  constructor(
    private readonly reports: ShiftReportService,
    private readonly settings: ShiftSettingsService
  ) {}

  @Get('coverage')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Cobertura de la sede activa: personal requerido vs asignado por turno y día, con déficits' })
  @ApiStandardError()
  coverage(@CurrentUser() ctx: AuthContext, @Query() query: ShiftReportQueryRequestDto) {
    return this.reports.coverage(query, toShiftActor(ctx))
  }

  @Get('worked-hours')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Horas programadas y cumplidas por empleado: ordinarias, nocturnas, dominicales/festivas (zona de la sede)' })
  @ApiStandardError()
  workedHours(@CurrentUser() ctx: AuthContext, @Query() query: ShiftReportQueryRequestDto) {
    return this.reports.workedHours(query, toShiftActor(ctx))
  }

  @Get('settings')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Parámetros de turnos del hospital (descanso, tope semanal, franja nocturna)' })
  @ApiStandardError()
  getSettings(@CurrentUser() ctx: AuthContext) {
    return this.settings.get(toShiftActor(ctx))
  }

  @Put('settings')
  @HttpCode(200)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Actualizar parámetros de turnos del hospital' })
  @ApiBody({ type: UpdateShiftSettingsRequestDto })
  @ApiStandardError()
  updateSettings(@CurrentUser() ctx: AuthContext, @Body() dto: UpdateShiftSettingsRequestDto) {
    return this.settings.update(dto, toShiftActor(ctx))
  }

  @Get('holidays')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Festivos registrados del hospital' })
  @ApiStandardError()
  holidays(@CurrentUser() ctx: AuthContext, @Query('year') year?: string) {
    return this.settings.listHolidays(toShiftActor(ctx), year ? Number(year) : undefined)
  }

  @Post('holidays')
  @HttpCode(201)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Registrar un festivo' })
  @ApiBody({ type: CreateShiftHolidayRequestDto })
  @ApiStandardError()
  addHoliday(@CurrentUser() ctx: AuthContext, @Body() dto: CreateShiftHolidayRequestDto) {
    return this.settings.addHoliday(dto, toShiftActor(ctx))
  }

  @Delete('holidays/:date')
  @HttpCode(204)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Quitar un festivo' })
  @ApiStandardError()
  async removeHoliday(@CurrentUser() ctx: AuthContext, @Param('date') date: string): Promise<void> {
    await this.settings.removeHoliday(date, toShiftActor(ctx))
  }
}
