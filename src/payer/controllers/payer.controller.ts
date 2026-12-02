import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CreatePayerRequestDto, UpdatePayerRequestDto } from '../dto/request/create-payer-request.dto'
import { AssignCoveragePayerRequestDto, LinkCoveragesQueryDto, PayerQueryRequestDto } from '../dto/request/payer-query-request.dto'
import { LinkCoveragesResponseDto, PayerCoverageResponseDto, PayerResponseDto, PayerSummaryResponseDto } from '../dto/response/payer-response.dto'
import { PayerActor } from '../interfaces/payer.interface'
import { PayerService } from '../services/payer.service'

/** Pagadores: EPS, aseguradoras y demás entidades responsables de pago. */
@ApiTags('Payers')
@ApiBearerAuth('JWT-auth')
@Controller('payers')
export class PayerController {
  constructor(private readonly payerService: PayerService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Crear pagador (EPS/aseguradora)' })
  @ApiBody({ type: CreatePayerRequestDto })
  @ApiStandardResponse(PayerResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePayerRequestDto): Promise<PayerResponseDto> {
    return this.payerService.create(dto, this.actor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('payer:read')
  @ApiOperation({ summary: 'Listar pagadores (filtros tipo, estado y búsqueda por nombre/NIT/código)' })
  @ApiStandardResponse(PayerResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: PayerQueryRequestDto): Promise<PayerResponseDto[]> {
    return this.payerService.list(query, this.actor(ctx))
  }

  @Get('summary')
  @HttpCode(200)
  @RequirePermission('payer:read')
  @ApiOperation({ summary: 'Resumen: pagadores por tipo/estado y coberturas activas por pagador' })
  @ApiStandardResponse(PayerSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentUser() ctx: AuthContext): Promise<PayerSummaryResponseDto> {
    return this.payerService.summary(this.actor(ctx))
  }

  @Patch('coverages/:coverageId')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Asignar (o quitar con null) el pagador de una cobertura de paciente' })
  @ApiBody({ type: AssignCoveragePayerRequestDto })
  @ApiStandardResponse(PayerCoverageResponseDto, 200)
  @ApiStandardError()
  async assignCoverage(
    @CurrentUser() ctx: AuthContext,
    @Param('coverageId', ParseUUIDPipe) coverageId: string,
    @Body() dto: AssignCoveragePayerRequestDto
  ): Promise<PayerCoverageResponseDto> {
    return this.payerService.assignCoveragePayer(coverageId, dto.payerId ?? null, this.actor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('payer:read')
  @ApiOperation({ summary: 'Detalle de pagador' })
  @ApiStandardResponse(PayerResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayerResponseDto> {
    return this.payerService.findById(id, this.actor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Actualizar pagador' })
  @ApiBody({ type: UpdatePayerRequestDto })
  @ApiStandardResponse(PayerResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePayerRequestDto
  ): Promise<PayerResponseDto> {
    return this.payerService.update(id, dto, this.actor(ctx))
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Activar pagador' })
  @ApiStandardResponse(PayerResponseDto, 200)
  @ApiStandardError()
  async activate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayerResponseDto> {
    return this.payerService.setStatus(id, 'active', this.actor(ctx))
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Inactivar pagador' })
  @ApiStandardResponse(PayerResponseDto, 200)
  @ApiStandardError()
  async deactivate(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayerResponseDto> {
    return this.payerService.setStatus(id, 'inactive', this.actor(ctx))
  }

  @Get(':id/coverages')
  @HttpCode(200)
  @RequirePermission('payer:read')
  @ApiOperation({ summary: 'Coberturas activas (pacientes) vinculadas al pagador' })
  @ApiStandardResponse(PayerCoverageResponseDto, 200)
  @ApiStandardError()
  async coverages(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PayerCoverageResponseDto[]> {
    return this.payerService.listActiveCoverages(id, this.actor(ctx))
  }

  @Post(':id/link-coverages')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Migración asistida: vincula coberturas cuyo provider_name coincide con el nombre del pagador' })
  @ApiStandardResponse(LinkCoveragesResponseDto, 200)
  @ApiStandardError()
  async linkCoverages(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: LinkCoveragesQueryDto
  ): Promise<LinkCoveragesResponseDto> {
    return this.payerService.linkCoverages(id, query.dryRun, this.actor(ctx))
  }

  private actor(ctx: AuthContext): PayerActor {
    if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
    return { userId: ctx.userId, tenantId: ctx.tenantId, facilityId: ctx.facilityId }
  }
}
