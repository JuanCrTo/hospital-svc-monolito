import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  CloseGlosaRequestDto,
  ConciliateGlosaRequestDto,
  CreateGlosaRequestDto,
  GlosaQueryRequestDto,
  ResolveGlosaRequestDto,
  RespondGlosaRequestDto
} from '../dto/request/claim-glosa-request.dto'
import { GlosaResponseDto } from '../dto/response/claim-glosa-response.dto'
import { ClaimGlosaService } from '../services/claim-glosa.service'
import { toClaimsActor } from './claims-actor'

/** Glosas: registro, respuesta del prestador, decisión, conciliación y cierre. */
@ApiTags('Claims Audit')
@ApiBearerAuth('JWT-auth')
@Controller('claims-audit')
export class ClaimGlosaController {
  constructor(private readonly glosaService: ClaimGlosaService) {}

  @Post('filings/:id/glosas')
  @HttpCode(201)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Registrar glosa del pagador sobre una factura o línea de la radicación' })
  @ApiBody({ type: CreateGlosaRequestDto })
  @ApiStandardResponse(GlosaResponseDto, 201)
  @ApiStandardError()
  async create(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) filingId: string,
    @Body() dto: CreateGlosaRequestDto
  ): Promise<GlosaResponseDto> {
    return this.glosaService.create(filingId, dto, toClaimsActor(ctx))
  }

  @Get('glosas')
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Listar glosas (por radicación, factura, estado, concepto o vencidas)' })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: GlosaQueryRequestDto): Promise<GlosaResponseDto[]> {
    return this.glosaService.list(query, toClaimsActor(ctx))
  }

  @Get('glosas/:id')
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Detalle de glosa con historial de eventos' })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<GlosaResponseDto> {
    return this.glosaService.findById(id, toClaimsActor(ctx))
  }

  @Post('glosas/:id/respond')
  @HttpCode(200)
  @RequirePermission('claims:respond')
  @ApiOperation({ summary: 'Responder glosa (prestador): 996 no aceptada, 997 parcial, 998 total' })
  @ApiBody({ type: RespondGlosaRequestDto })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async respond(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RespondGlosaRequestDto
  ): Promise<GlosaResponseDto> {
    return this.glosaService.respond(id, dto, toClaimsActor(ctx))
  }

  @Post('glosas/:id/resolve')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Registrar decisión del pagador sobre la respuesta' })
  @ApiBody({ type: ResolveGlosaRequestDto })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async resolve(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveGlosaRequestDto
  ): Promise<GlosaResponseDto> {
    return this.glosaService.resolve(id, dto, toClaimsActor(ctx))
  }

  @Post('glosas/:id/conciliate')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Registrar conciliación con acta (glosa ratificada o aceptada parcial)' })
  @ApiBody({ type: ConciliateGlosaRequestDto })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async conciliate(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConciliateGlosaRequestDto
  ): Promise<GlosaResponseDto> {
    return this.glosaService.conciliate(id, dto, toClaimsActor(ctx))
  }

  @Post('glosas/:id/close')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Cerrar glosa' })
  @ApiBody({ type: CloseGlosaRequestDto })
  @ApiStandardResponse(GlosaResponseDto, 200)
  @ApiStandardError()
  async close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseGlosaRequestDto): Promise<GlosaResponseDto> {
    return this.glosaService.close(id, dto, toClaimsActor(ctx))
  }
}
