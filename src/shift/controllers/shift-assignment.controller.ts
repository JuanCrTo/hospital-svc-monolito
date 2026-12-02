import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  CancelShiftAssignmentRequestDto,
  CreateShiftAssignmentRequestDto,
  ShiftAssignmentQueryRequestDto
} from '../dto/request/shift-assignment-request.dto'
import { ShiftAssignmentService } from '../services/shift-assignment.service'
import { toShiftActor } from '../utils/actor.util'

/** Programación de turnos del personal en la sede activa. */
@ApiTags('Shifts - Assignments')
@ApiBearerAuth('JWT-auth')
@Controller('shifts/assignments')
export class ShiftAssignmentController {
  constructor(private readonly service: ShiftAssignmentService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Asignar un empleado a un turno en una fecha' })
  @ApiBody({ type: CreateShiftAssignmentRequestDto })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateShiftAssignmentRequestDto) {
    return this.service.create(dto, toShiftActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Listar turnos de la sede activa (rango de fechas, empleado, departamento, estado)' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query() query: ShiftAssignmentQueryRequestDto) {
    return this.service.list(query, toShiftActor(ctx))
  }

  @Get('mine')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Mis turnos (empleado vinculado al usuario autenticado)' })
  @ApiStandardError()
  mine(@CurrentUser() ctx: AuthContext, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.mine(toShiftActor(ctx), from, to)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Detalle de un turno' })
  @ApiStandardError()
  findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.findById(id, toShiftActor(ctx))
  }

  @Patch(':id/confirm')
  @HttpCode(200)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Confirmar un turno planificado' })
  @ApiStandardError()
  confirm(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.confirm(id, toShiftActor(ctx))
  }

  @Patch(':id/complete')
  @HttpCode(200)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Marcar un turno confirmado como cumplido (solo después de su inicio)' })
  @ApiStandardError()
  complete(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.complete(id, toShiftActor(ctx))
  }

  @Patch(':id/absent')
  @HttpCode(200)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Marcar ausencia en un turno confirmado (solo después de su inicio)' })
  @ApiStandardError()
  absent(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.markAbsent(id, toShiftActor(ctx))
  }

  @Patch(':id/cancel')
  @HttpCode(200)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Cancelar un turno (motivo obligatorio; también en periodos publicados, auditado)' })
  @ApiBody({ type: CancelShiftAssignmentRequestDto })
  @ApiStandardError()
  cancel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelShiftAssignmentRequestDto) {
    return this.service.cancel(id, dto.reason, toShiftActor(ctx))
  }
}
