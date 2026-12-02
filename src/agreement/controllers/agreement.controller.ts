import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AgreementService } from '../services/agreement.service'
import { AgreementActor } from '../interfaces/agreement.interface'
import { AgreementStatusActionRequestDto, CreateAgreementRequestDto, UpdateAgreementRequestDto } from '../dto/request/create-agreement-request.dto'
import {
  AgreementConsumptionQueryRequestDto,
  AgreementExpiringQueryRequestDto,
  AgreementQueryRequestDto,
  AgreementQuoteQueryRequestDto
} from '../dto/request/agreement-query-request.dto'
import { UpsertAgreementTariffsRequestDto } from '../dto/request/agreement-tariff-request.dto'
import {
  AgreementConsumptionResponseDto,
  AgreementExpiringResponseDto,
  AgreementQuoteResponseDto,
  AgreementResponseDto,
  AgreementTariffResponseDto
} from '../dto/response/agreement-response.dto'

/** Convenios con pagadores (parte empresarial interna). */
@ApiTags('Agreements')
@ApiBearerAuth('JWT-auth')
@Controller('agreements')
export class AgreementController {
  constructor(private readonly agreementService: AgreementService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Crear convenio en borrador' })
  @ApiBody({ type: CreateAgreementRequestDto })
  @ApiStandardResponse(AgreementResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateAgreementRequestDto): Promise<AgreementResponseDto> {
    return this.agreementService.create(dto, this.actor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Listar convenios (filtros y paginación)' })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: AgreementQueryRequestDto): Promise<AgreementResponseDto[]> {
    return this.agreementService.list(query, this.actor(ctx))
  }

  @Get('quote')
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Cotizar un servicio según el convenio vigente aplicable' })
  @ApiStandardResponse(AgreementQuoteResponseDto, 200)
  @ApiStandardError()
  async quote(@CurrentUser() ctx: AuthContext, @Query() query: AgreementQuoteQueryRequestDto): Promise<AgreementQuoteResponseDto> {
    const actor = this.actor(ctx)
    return this.agreementService.quote({ ...query, facilityId: query.facilityId ?? actor.facilityId ?? undefined }, actor.tenantId)
  }

  @Get('expiring')
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Convenios vigentes que vencen en los próximos N días' })
  @ApiStandardResponse(AgreementExpiringResponseDto, 200)
  @ApiStandardError()
  async expiring(@CurrentUser() ctx: AuthContext, @Query() query: AgreementExpiringQueryRequestDto): Promise<AgreementExpiringResponseDto[]> {
    return this.agreementService.expiring(query.days, this.actor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Detalle del convenio con sedes y tarifas' })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AgreementResponseDto> {
    return this.agreementService.findById(id, this.actor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Editar convenio (no terminado)' })
  @ApiBody({ type: UpdateAgreementRequestDto })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgreementRequestDto
  ): Promise<AgreementResponseDto> {
    return this.agreementService.update(id, dto, this.actor(ctx))
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Activar convenio (borrador/suspendido → vigente)' })
  @ApiBody({ type: AgreementStatusActionRequestDto, required: false })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async activate(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AgreementStatusActionRequestDto
  ): Promise<AgreementResponseDto> {
    return this.agreementService.activate(id, this.actor(ctx), dto?.reason)
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Suspender convenio vigente' })
  @ApiBody({ type: AgreementStatusActionRequestDto, required: false })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async suspend(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AgreementStatusActionRequestDto
  ): Promise<AgreementResponseDto> {
    return this.agreementService.suspend(id, this.actor(ctx), dto?.reason)
  }

  @Post(':id/terminate')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Terminar convenio (vigente/suspendido)' })
  @ApiBody({ type: AgreementStatusActionRequestDto, required: false })
  @ApiStandardResponse(AgreementResponseDto, 200)
  @ApiStandardError()
  async terminate(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AgreementStatusActionRequestDto
  ): Promise<AgreementResponseDto> {
    return this.agreementService.terminate(id, this.actor(ctx), dto?.reason)
  }

  @Get(':id/consumption')
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Consumo frente al techo (pendiente integración con facturación)' })
  @ApiStandardResponse(AgreementConsumptionResponseDto, 200)
  @ApiStandardError()
  async consumption(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: AgreementConsumptionQueryRequestDto
  ): Promise<AgreementConsumptionResponseDto> {
    return this.agreementService.consumption(id, this.actor(ctx), query.billedValue)
  }

  @Get(':id/tariffs')
  @HttpCode(200)
  @RequirePermission('agreement:read')
  @ApiOperation({ summary: 'Tarifas pactadas del convenio' })
  @ApiStandardResponse(AgreementTariffResponseDto, 200)
  @ApiStandardError()
  async listTariffs(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AgreementTariffResponseDto[]> {
    return this.agreementService.listTariffs(id, this.actor(ctx))
  }

  @Put(':id/tariffs')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Carga en lote de tarifas (upsert por código; replace opcional)' })
  @ApiBody({ type: UpsertAgreementTariffsRequestDto })
  @ApiStandardResponse(AgreementTariffResponseDto, 200)
  @ApiStandardError()
  async upsertTariffs(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertAgreementTariffsRequestDto
  ): Promise<AgreementTariffResponseDto[]> {
    return this.agreementService.upsertTariffs(id, dto, this.actor(ctx))
  }

  @Delete(':id/tariffs/:tariffId')
  @HttpCode(204)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Eliminar una tarifa pactada' })
  @ApiStandardResponse(null, 204)
  @ApiStandardError()
  async removeTariff(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('tariffId', ParseUUIDPipe) tariffId: string
  ): Promise<void> {
    await this.agreementService.removeTariff(id, tariffId, this.actor(ctx))
  }

  private actor(ctx: AuthContext): AgreementActor {
    if (!ctx.tenantId) throw new ForbiddenException('A tenant context is required')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }
}
