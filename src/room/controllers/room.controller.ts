import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  ChangeRoomStatusRequestDto,
  CreateRoomRequestDto,
  RoomQueryRequestDto,
  RoomRangeQueryRequestDto,
  RoomUtilizationQueryRequestDto,
  UpdateRoomRequestDto
} from '../dto/request/room-request.dto'
import { RoomDetailResponseDto, RoomResponseDto, RoomStatusHistoryResponseDto } from '../dto/response/room-response.dto'
import { RoomActor, RoomAvailability, RoomUtilization } from '../interfaces/room.interface'
import { RoomAvailabilityService } from '../services/room-availability.service'
import { RoomService } from '../services/room.service'

/** Consultorios de la sede activa del token (el hospital y la sede nunca vienen del cliente). */
@ApiTags('Rooms')
@ApiBearerAuth('JWT-auth')
@Controller('rooms')
export class RoomController {
  constructor(
    private readonly roomService: RoomService,
    private readonly availabilityService: RoomAvailabilityService
  ) {}

  private actor(ctx: AuthContext): RoomActor {
    if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
    if (!ctx.facilityId) throw new ForbiddenException('An active facility context is required')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('room:write')
  @ApiOperation({ summary: 'Crear un consultorio en la sede actual' })
  @ApiBody({ type: CreateRoomRequestDto })
  @ApiStandardResponse(RoomResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateRoomRequestDto): Promise<RoomResponseDto> {
    return this.roomService.create(dto, this.actor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('room:read')
  @ApiOperation({ summary: 'Listar consultorios de la sede (tipo, estado, departamento, disponibles en una fecha/hora)' })
  @ApiStandardResponse(RoomResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: RoomQueryRequestDto): Promise<RoomResponseDto[]> {
    return this.roomService.findAll(query, this.actor(ctx))
  }

  @Get('utilization')
  @HttpCode(200)
  @RequirePermission('room:read')
  @ApiOperation({ summary: 'Ocupación: horas agendadas vs disponibles por consultorio y semana' })
  @ApiStandardError()
  async utilization(@CurrentUser() ctx: AuthContext, @Query() query: RoomUtilizationQueryRequestDto): Promise<RoomUtilization> {
    return this.availabilityService.utilization(query, this.actor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('room:read')
  @ApiOperation({ summary: 'Detalle del consultorio con sus agendas y próximas citas' })
  @ApiStandardResponse(RoomDetailResponseDto, 200)
  @ApiStandardError()
  async findOne(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<RoomDetailResponseDto> {
    return this.roomService.findOne(id, this.actor(ctx))
  }

  @Get(':id/history')
  @HttpCode(200)
  @RequirePermission('room:read')
  @ApiOperation({ summary: 'Historial inmutable de estados del consultorio' })
  @ApiStandardResponse(RoomStatusHistoryResponseDto, 200)
  @ApiStandardError()
  async history(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<RoomStatusHistoryResponseDto[]> {
    return this.roomService.history(id, this.actor(ctx))
  }

  @Get(':id/availability')
  @HttpCode(200)
  @RequirePermission('room:read')
  @ApiOperation({ summary: 'Franjas libres y ocupadas del consultorio por rango de fechas (zona horaria de la sede)' })
  @ApiStandardError()
  async availability(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RoomRangeQueryRequestDto
  ): Promise<RoomAvailability> {
    return this.availabilityService.availability(id, query, this.actor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('room:write')
  @ApiOperation({ summary: 'Modificar datos del consultorio (no el código ni el estado)' })
  @ApiBody({ type: UpdateRoomRequestDto })
  @ApiStandardResponse(RoomResponseDto, 200)
  @ApiStandardError()
  async update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoomRequestDto): Promise<RoomResponseDto> {
    return this.roomService.update(id, dto, this.actor(ctx))
  }

  @Patch(':id/status')
  @HttpCode(200)
  @RequirePermission('room:manage_status')
  @ApiOperation({ summary: 'Poner en mantenimiento, inactivar o reactivar (motivo obligatorio; sin agendas ni citas futuras asignadas)' })
  @ApiBody({ type: ChangeRoomStatusRequestDto })
  @ApiStandardResponse(RoomResponseDto, 200)
  @ApiStandardError()
  async changeStatus(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeRoomStatusRequestDto
  ): Promise<RoomResponseDto> {
    return this.roomService.changeStatus(id, dto, this.actor(ctx))
  }
}
