import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ReferralService } from '../services/referral.service'
import { ReferralActor } from '../interfaces/referral.interface'
import { CreateReferralRequestDto, UpdateReferralRequestDto } from '../dto/request/create-referral-request.dto'
import {
  AcceptReferralRequestDto,
  CancelReferralRequestDto,
  CounterReferenceRequestDto,
  RejectReferralRequestDto
} from '../dto/request/referral-action-request.dto'
import { ReferralQueryRequestDto } from '../dto/request/referral-query-request.dto'
import { ReferralResponseDto } from '../dto/response/referral-response.dto'

/** Remisiones: referencia y contrarreferencia. */
@ApiTags('Referrals')
@ApiBearerAuth('JWT-auth')
@Controller('clinical/referrals')
export class ReferralController {
  constructor(private readonly referralService: ReferralService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Crear remisión en borrador desde un encuentro clínico' })
  @ApiBody({ type: CreateReferralRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateReferralRequestDto): Promise<ReferralResponseDto> {
    return this.referralService.create(dto, this.actor(ctx))
  }

  @RequireCareRelationship({ source: 'query' })
  @Get()
  @HttpCode(200)
  @RequirePermission('referral:read')
  @ApiOperation({ summary: 'Listar remisiones de la sede (origen o destino)' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: ReferralQueryRequestDto): Promise<ReferralResponseDto[]> {
    return this.referralService.list(query, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Get(':id')
  @HttpCode(200)
  @RequirePermission('referral:read')
  @ApiOperation({ summary: 'Detalle de remisión con contrarreferencia' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ReferralResponseDto> {
    return this.referralService.findById(id, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Editar remisión en borrador' })
  @ApiBody({ type: UpdateReferralRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReferralRequestDto
  ): Promise<ReferralResponseDto> {
    return this.referralService.update(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/send')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Enviar remisión al destino' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async send(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ReferralResponseDto> {
    return this.referralService.send(id, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/accept')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Aceptar remisión (o registrar aceptación de la IPS externa)' })
  @ApiBody({ type: AcceptReferralRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async accept(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcceptReferralRequestDto
  ): Promise<ReferralResponseDto> {
    return this.referralService.accept(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Rechazar remisión con motivo' })
  @ApiBody({ type: RejectReferralRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async reject(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectReferralRequestDto
  ): Promise<ReferralResponseDto> {
    return this.referralService.reject(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/attend')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Marcar remisión como atendida' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async attend(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ReferralResponseDto> {
    return this.referralService.attend(id, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/counter-reference')
  @HttpCode(201)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Registrar contrarreferencia (cierra la remisión)' })
  @ApiBody({ type: CounterReferenceRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 201)
  @ApiStandardError()
  async counterReference(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CounterReferenceRequestDto
  ): Promise<ReferralResponseDto> {
    return this.referralService.counterReference(id, dto, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Cerrar remisión sin contrarreferencia (rechazada, aceptada o atendida)' })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ReferralResponseDto> {
    return this.referralService.close(id, this.actor(ctx))
  }

  @RequireCareRelationship({ resource: 'referral' })
  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('referral:write')
  @ApiOperation({ summary: 'Cancelar remisión' })
  @ApiBody({ type: CancelReferralRequestDto })
  @ApiStandardResponse(ReferralResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelReferralRequestDto
  ): Promise<ReferralResponseDto> {
    return this.referralService.cancel(id, dto, this.actor(ctx))
  }

  private actor(ctx: AuthContext): ReferralActor {
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId ?? '' }
  }
}
