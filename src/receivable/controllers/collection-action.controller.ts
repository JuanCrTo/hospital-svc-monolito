import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreateCollectionActionRequestDto } from '../dto/request/create-collection-action-request.dto'
import { CollectionActionQueryRequestDto, CollectionAgendaQueryRequestDto } from '../dto/request/collection-action-query-request.dto'
import { CollectionActionPageResponseDto, CollectionActionResponseDto } from '../dto/response/collection-action-response.dto'
import { CollectionActionService } from '../services/collection-action.service'
import { toReceivableActor } from '../utils/actor.util'

/** Gestión de cobro de cartera. */
@ApiTags('Receivables - Collection')
@ApiBearerAuth('JWT-auth')
@Controller('receivables/collection-actions')
export class CollectionActionController {
  constructor(private readonly actionService: CollectionActionService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('receivable:write')
  @ApiOperation({ summary: 'Registrar gestión de cobro sobre un deudor y/o factura' })
  @ApiBody({ type: CreateCollectionActionRequestDto })
  @ApiStandardResponse(CollectionActionResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateCollectionActionRequestDto): Promise<CollectionActionResponseDto> {
    return this.actionService.create(dto, toReceivableActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Listar gestiones de cobro' })
  @ApiStandardResponse(CollectionActionPageResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: CollectionActionQueryRequestDto): Promise<CollectionActionPageResponseDto> {
    return this.actionService.list(query, toReceivableActor(ctx))
  }

  @Get('agenda')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Agenda de próximos contactos (última gestión por deudor)' })
  @ApiStandardResponse(CollectionActionResponseDto, 200)
  @ApiStandardError()
  async agenda(@CurrentUser() ctx: AuthContext, @Query() query: CollectionAgendaQueryRequestDto): Promise<CollectionActionResponseDto[]> {
    return this.actionService.agenda(query, toReceivableActor(ctx))
  }
}
