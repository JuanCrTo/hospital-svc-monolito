import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ProposeShiftSwapRequestDto, ShiftSwapDecisionRequestDto } from '../dto/request/shift-swap-request.dto'
import { ShiftSwapService } from '../services/shift-swap.service'
import { toShiftActor } from '../utils/actor.util'

/** Intercambio de turnos: A propone, B acepta, una tercera persona con permiso aprueba. */
@ApiTags('Shifts - Swaps')
@ApiBearerAuth('JWT-auth')
@Controller('shifts/swaps')
export class ShiftSwapController {
  constructor(private readonly service: ShiftSwapService) {}

  @Post()
  @HttpCode(201)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Proponer un intercambio (el empleado vinculado al usuario ofrece su turno)' })
  @ApiBody({ type: ProposeShiftSwapRequestDto })
  @ApiStandardError()
  propose(@CurrentUser() ctx: AuthContext, @Body() dto: ProposeShiftSwapRequestDto) {
    return this.service.propose(dto, toShiftActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Listar intercambios de la sede activa' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query('status') status?: string) {
    return this.service.list(toShiftActor(ctx), status)
  }

  @Get('mine')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Mis intercambios (como proponente o contraparte)' })
  @ApiStandardError()
  mine(@CurrentUser() ctx: AuthContext) {
    return this.service.mine(toShiftActor(ctx))
  }

  @Patch(':id/accept')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'La contraparte (B) acepta la propuesta' })
  @ApiStandardError()
  accept(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.accept(id, toShiftActor(ctx))
  }

  @Patch(':id/decline')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'La contraparte (B) rechaza la propuesta' })
  @ApiStandardError()
  decline(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.decline(id, toShiftActor(ctx))
  }

  @Patch(':id/cancel')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'El proponente cancela un intercambio abierto' })
  @ApiStandardError()
  cancel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(id, toShiftActor(ctx))
  }

  @Patch(':id/approve')
  @HttpCode(200)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Aprobar (tercera persona): intercambia ambos turnos de forma atómica' })
  @ApiBody({ type: ShiftSwapDecisionRequestDto })
  @ApiStandardError()
  approve(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ShiftSwapDecisionRequestDto) {
    return this.service.approve(id, dto.note, toShiftActor(ctx))
  }

  @Patch(':id/reject')
  @HttpCode(200)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Rechazar un intercambio aceptado (nota obligatoria)' })
  @ApiBody({ type: ShiftSwapDecisionRequestDto })
  @ApiStandardError()
  reject(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ShiftSwapDecisionRequestDto) {
    return this.service.reject(id, dto.note, toShiftActor(ctx))
  }
}
