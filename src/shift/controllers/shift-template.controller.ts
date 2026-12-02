import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateShiftTemplateRequestDto, UpdateShiftTemplateRequestDto } from '../dto/request/shift-template-request.dto'
import { ShiftTemplateService } from '../services/shift-template.service'
import { toShiftActor } from '../utils/actor.util'

/** Catálogo de plantillas de turno. */
@ApiTags('Shifts - Templates')
@ApiBearerAuth('JWT-auth')
@Controller('shifts/templates')
export class ShiftTemplateController {
  constructor(private readonly service: ShiftTemplateService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Crear plantilla de turno' })
  @ApiBody({ type: CreateShiftTemplateRequestDto })
  @ApiStandardError()
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateShiftTemplateRequestDto) {
    return this.service.create(dto, toShiftActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Listar plantillas de la sede activa (y las de todo el hospital)' })
  @ApiStandardError()
  list(@CurrentUser() ctx: AuthContext, @Query('status') status?: string) {
    return this.service.list(toShiftActor(ctx), status)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('shift:read')
  @ApiOperation({ summary: 'Detalle de plantilla' })
  @ApiStandardError()
  findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.findById(id, toShiftActor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('shift:write')
  @ApiOperation({ summary: 'Editar o desactivar una plantilla (no altera turnos ya programados)' })
  @ApiBody({ type: UpdateShiftTemplateRequestDto })
  @ApiStandardError()
  update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateShiftTemplateRequestDto) {
    return this.service.update(id, dto, toShiftActor(ctx))
  }
}
