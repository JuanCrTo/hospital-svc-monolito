import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PqrsService } from '../pqrs.service'
import { PqrsActor } from '../interfaces/pqrs.interface'
import { StaffCreatePqrsRequestDto } from '../dto/request/create-pqrs-request.dto'
import { StaffPqrsQueryRequestDto } from '../dto/request/pqrs-query-request.dto'
import { AddPqrsMessageRequestDto, AssignPqrsRequestDto, RespondPqrsRequestDto } from '../dto/request/pqrs-action-request.dto'
import { PqrsResponseDto } from '../dto/response/pqrs-response.dto'

/** Bandeja de gestión de PQRS (atención al usuario / SIAU). */
@ApiTags('PQRS')
@ApiBearerAuth('JWT-auth')
@Controller('pqrs')
export class PqrsController {
  constructor(private readonly pqrsService: PqrsService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('pqrs:write')
  @ApiOperation({ summary: 'Radicar PQRS recibida por ventanilla, teléfono o correo' })
  @ApiBody({ type: StaffCreatePqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: StaffCreatePqrsRequestDto): Promise<PqrsResponseDto> {
    return this.pqrsService.file({ ...dto, tenantId: ctx.tenantId, createdBy: ctx.userId })
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('pqrs:read')
  @ApiOperation({ summary: 'Listar PQRS (filtros por estado, tipo, responsable y vencidas)' })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: StaffPqrsQueryRequestDto): Promise<PqrsResponseDto[]> {
    return this.pqrsService.list(ctx.tenantId, query, true)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('pqrs:read')
  @ApiOperation({ summary: 'Detalle de PQRS con su seguimiento' })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PqrsResponseDto> {
    return this.pqrsService.findById(id, this.actor(ctx))
  }

  @Post(':id/assign')
  @HttpCode(200)
  @RequirePermission('pqrs:write')
  @ApiOperation({ summary: 'Asignar responsable (pasa a en trámite)' })
  @ApiBody({ type: AssignPqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async assign(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignPqrsRequestDto): Promise<PqrsResponseDto> {
    return this.pqrsService.assign(id, dto, this.actor(ctx))
  }

  @Post(':id/messages')
  @HttpCode(201)
  @RequirePermission('pqrs:write')
  @ApiOperation({ summary: 'Agregar seguimiento visible para el paciente' })
  @ApiBody({ type: AddPqrsMessageRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 201)
  @ApiStandardError()
  async addMessage(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddPqrsMessageRequestDto
  ): Promise<PqrsResponseDto> {
    return this.pqrsService.addMessage(id, dto.message, this.actor(ctx))
  }

  @Post(':id/respond')
  @HttpCode(200)
  @RequirePermission('pqrs:write')
  @ApiOperation({ summary: 'Dar respuesta de fondo' })
  @ApiBody({ type: RespondPqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async respond(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RespondPqrsRequestDto
  ): Promise<PqrsResponseDto> {
    return this.pqrsService.respond(id, dto, this.actor(ctx))
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('pqrs:write')
  @ApiOperation({ summary: 'Cerrar PQRS respondida' })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PqrsResponseDto> {
    return this.pqrsService.close(id, this.actor(ctx))
  }

  private actor(ctx: AuthContext): PqrsActor {
    return { userId: ctx.userId, tenantId: ctx.tenantId, authorType: 'staff' }
  }
}
