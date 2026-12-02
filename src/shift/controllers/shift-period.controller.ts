import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateShiftPeriodRequestDto } from '../dto/request/shift-period-request.dto'
import { ShiftPeriodService } from '../services/shift-period.service'
import { toShiftActor } from '../utils/actor.util'

/** Periodos de programación: borrador → publicado. */
@ApiTags('Shifts - Periods')
@ApiBearerAuth('JWT-auth')
@Controller('shifts/periods')
export class ShiftPeriodController {
  constructor(private readonly service: ShiftPeriodService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Declarar un periodo de programación (borrador)' })
  @ApiBody({ type: CreateShiftPeriodRequestDto })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateShiftPeriodRequestDto) {
    return this.service.create(dto, toShiftActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Listar periodos de la sede activa' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query('status') status?: string) {
    return this.service.list(toShiftActor(ctx), status)
  }

  @Patch(':id/publish')
  @HttpCode(200)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Publicar la programación del periodo (después solo intercambios o cancelaciones)' })
  @ApiStandardError()
  publish(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.publish(id, toShiftActor(ctx))
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Eliminar un periodo en borrador' })
  @ApiStandardError()
  async remove(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.service.removeDraft(id, toShiftActor(ctx))
  }
}
