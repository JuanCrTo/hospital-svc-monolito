import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { FOLLOW_UP_PERMISSION_READ, FOLLOW_UP_PERMISSION_WRITE } from '../constants/follow-up.constants'
import { FollowUpPlanService } from '../services/follow-up-plan.service'
import { FollowUpTaskService } from '../services/follow-up-task.service'
import {
  ChangeFollowUpPlanStatusRequestDto,
  CreateFollowUpPlanRequestDto,
  FollowUpPlanQueryRequestDto,
  UpdateFollowUpPlanRequestDto
} from '../dto/request/follow-up-plan-request.dto'
import { CompleteFollowUpTaskRequestDto, CreateFollowUpTaskRequestDto, FollowUpTaskQueryRequestDto } from '../dto/request/follow-up-task-request.dto'
import { FollowUpPlanResponseDto, FollowUpTaskResponseDto } from '../dto/response/follow-up-response.dto'
import { toFollowUpActor } from './actor.util'

/** Planes de seguimiento / cuidado y bandeja de tareas del equipo. */
@ApiTags('Patient Follow-up')
@ApiBearerAuth('JWT-auth')
@Controller('clinical/follow-ups')
export class FollowUpController {
  constructor(
    private readonly planService: FollowUpPlanService,
    private readonly taskService: FollowUpTaskService
  ) {}

  @Post()
  @HttpCode(201)
  @RequirePermission(FOLLOW_UP_PERMISSION_WRITE)
  @ApiOperation({ summary: 'Crear plan de seguimiento (opcionalmente con tareas iniciales)' })
  @ApiBody({ type: CreateFollowUpPlanRequestDto })
  @ApiStandardResponse(FollowUpPlanResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateFollowUpPlanRequestDto): Promise<FollowUpPlanResponseDto> {
    return this.planService.create(dto, toFollowUpActor(ctx))
  }

  @RequireCareRelationship({ source: 'query' })
  @Get()
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_READ)
  @ApiOperation({ summary: 'Listar planes de seguimiento (por paciente, estado, categoría, responsable o sede)' })
  @ApiStandardResponse(FollowUpPlanResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: FollowUpPlanQueryRequestDto): Promise<FollowUpPlanResponseDto[]> {
    return this.planService.list(toFollowUpActor(ctx).tenantId, query)
  }

  @RequireCareRelationship({ source: 'query' })
  @Get('tasks')
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_READ)
  @ApiOperation({ summary: 'Tareas de seguimiento pendientes y vencidas (por responsable, sede o fecha)' })
  @ApiStandardResponse(FollowUpTaskResponseDto, 200)
  @ApiStandardError()
  async listTasks(@CurrentUser() ctx: AuthContext, @Query() query: FollowUpTaskQueryRequestDto): Promise<FollowUpTaskResponseDto[]> {
    return this.taskService.list(toFollowUpActor(ctx).tenantId, query)
  }

  @RequireCareRelationship({ resource: 'follow_up_task', name: 'taskId' })
  @Post('tasks/:taskId/complete')
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_WRITE)
  @ApiOperation({ summary: 'Cerrar tarea como realizada u omitida, con resultado' })
  @ApiBody({ type: CompleteFollowUpTaskRequestDto })
  @ApiStandardResponse(FollowUpTaskResponseDto, 200)
  @ApiStandardError()
  async completeTask(
    @CurrentUser() ctx: AuthContext,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: CompleteFollowUpTaskRequestDto
  ): Promise<FollowUpTaskResponseDto> {
    return this.taskService.complete(taskId, dto, toFollowUpActor(ctx))
  }

  @RequireCareRelationship({ resource: 'follow_up_plan' })
  @Get(':id')
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_READ)
  @ApiOperation({ summary: 'Detalle del plan con sus tareas' })
  @ApiStandardResponse(FollowUpPlanResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<FollowUpPlanResponseDto> {
    return this.planService.findById(id, toFollowUpActor(ctx))
  }

  @RequireCareRelationship({ resource: 'follow_up_plan' })
  @Patch(':id')
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_WRITE)
  @ApiOperation({ summary: 'Actualizar objetivo, diagnóstico, responsable o fecha fin prevista' })
  @ApiBody({ type: UpdateFollowUpPlanRequestDto })
  @ApiStandardResponse(FollowUpPlanResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFollowUpPlanRequestDto
  ): Promise<FollowUpPlanResponseDto> {
    return this.planService.update(id, dto, toFollowUpActor(ctx))
  }

  @RequireCareRelationship({ resource: 'follow_up_plan' })
  @Post(':id/status')
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_WRITE)
  @ApiOperation({ summary: 'Cambiar estado del plan (activo, en_pausa, completado, cancelado)' })
  @ApiBody({ type: ChangeFollowUpPlanStatusRequestDto })
  @ApiStandardResponse(FollowUpPlanResponseDto, 200)
  @ApiStandardError()
  async changeStatus(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeFollowUpPlanStatusRequestDto
  ): Promise<FollowUpPlanResponseDto> {
    return this.planService.changeStatus(id, dto, toFollowUpActor(ctx))
  }

  @RequireCareRelationship({ resource: 'follow_up_plan' })
  @Post(':id/tasks')
  @HttpCode(201)
  @RequirePermission(FOLLOW_UP_PERMISSION_WRITE)
  @ApiOperation({ summary: 'Agregar tarea / hito al plan' })
  @ApiBody({ type: CreateFollowUpTaskRequestDto })
  @ApiStandardResponse(FollowUpTaskResponseDto, 201)
  @ApiStandardError()
  async addTask(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateFollowUpTaskRequestDto
  ): Promise<FollowUpTaskResponseDto> {
    return this.taskService.add(id, dto, toFollowUpActor(ctx))
  }
}
