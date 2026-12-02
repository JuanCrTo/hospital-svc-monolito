import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateEmployeeRequestDto, UpdateEmployeeRequestDto } from '../dto/request/create-employee-request.dto'
import { CreateEmployeeNoveltyRequestDto } from '../dto/request/employee-novelty-request.dto'
import { EmployeeQueryRequestDto } from '../dto/request/employee-query-request.dto'
import { LinkEmployeeUserRequestDto } from '../dto/request/link-employee-user-request.dto'
import { EmployeeResponseDto } from '../dto/response/employee-response.dto'
import { EmployeeSummaryResponseDto } from '../dto/response/employee-summary-response.dto'
import { EmployeeActor } from '../interfaces/employee.interface'
import { EmployeeService } from '../services/employee.service'

/** Fichas de empleados (talento humano) y novedades laborales. */
@ApiTags('Employees')
@ApiBearerAuth('JWT-auth')
@Controller('employees')
export class EmployeeController {
  constructor(private readonly employeeService: EmployeeService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('employee:write')
  @ApiOperation({ summary: 'Crear ficha de empleado' })
  @ApiBody({ type: CreateEmployeeRequestDto })
  @ApiStandardResponse(EmployeeResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateEmployeeRequestDto): Promise<EmployeeResponseDto> {
    return this.employeeService.create(dto, this.actor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('employee:read')
  @ApiOperation({ summary: 'Listar empleados con filtros' })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: EmployeeQueryRequestDto): Promise<EmployeeResponseDto[]> {
    return this.employeeService.list(query, this.actor(ctx))
  }

  @Get('summary')
  @HttpCode(200)
  @RequirePermission('employee:read')
  @ApiOperation({ summary: 'Resumen de talento humano del tenant' })
  @ApiStandardResponse(EmployeeSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentUser() ctx: AuthContext): Promise<EmployeeSummaryResponseDto> {
    return this.employeeService.summary(this.actor(ctx))
  }

  @Get('me')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Ficha de empleado del usuario autenticado (sin salario)' })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async me(@CurrentUser() ctx: AuthContext): Promise<EmployeeResponseDto> {
    return this.employeeService.findMine(this.actor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('employee:read')
  @ApiOperation({ summary: 'Detalle de empleado con historial de novedades' })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<EmployeeResponseDto> {
    return this.employeeService.findById(id, this.actor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('employee:write')
  @ApiOperation({ summary: 'Editar datos personales/contractuales (cargo, área, sede y salario van por novedad)' })
  @ApiBody({ type: UpdateEmployeeRequestDto })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeRequestDto
  ): Promise<EmployeeResponseDto> {
    return this.employeeService.update(id, dto, this.actor(ctx))
  }

  @Post(':id/novelties')
  @HttpCode(201)
  @RequirePermission('employee:write')
  @ApiOperation({ summary: 'Registrar novedad laboral (actualiza el estado de la ficha)' })
  @ApiBody({ type: CreateEmployeeNoveltyRequestDto })
  @ApiStandardResponse(EmployeeResponseDto, 201)
  @ApiStandardError()
  async registerNovelty(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateEmployeeNoveltyRequestDto
  ): Promise<EmployeeResponseDto> {
    return this.employeeService.registerNovelty(id, dto, this.actor(ctx))
  }

  @Post(':id/user')
  @HttpCode(200)
  @RequirePermission('employee:write')
  @ApiOperation({ summary: 'Vincular usuario existente del tenant' })
  @ApiBody({ type: LinkEmployeeUserRequestDto })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async linkUser(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkEmployeeUserRequestDto
  ): Promise<EmployeeResponseDto> {
    return this.employeeService.linkUser(id, dto.userId, this.actor(ctx))
  }

  @Delete(':id/user')
  @HttpCode(200)
  @RequirePermission('employee:write')
  @ApiOperation({ summary: 'Desvincular usuario de la ficha' })
  @ApiStandardResponse(EmployeeResponseDto, 200)
  @ApiStandardError()
  async unlinkUser(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<EmployeeResponseDto> {
    return this.employeeService.unlinkUser(id, this.actor(ctx))
  }

  private actor(ctx: AuthContext): EmployeeActor {
    return { userId: ctx.userId, tenantId: EmployeeService.assertTenant(ctx), facilityId: ctx.facilityId }
  }
}
