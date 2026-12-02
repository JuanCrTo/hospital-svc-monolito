import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  AddFilingInvoicesRequestDto,
  ClaimFilingQueryRequestDto,
  CreateClaimFilingRequestDto,
  FileClaimFilingRequestDto,
  ReturnClaimFilingRequestDto
} from '../dto/request/claim-filing-request.dto'
import { ClaimFilingPageResponseDto, ClaimFilingResponseDto, PrecheckResponseDto } from '../dto/response/claim-filing-response.dto'
import { ClaimFilingService } from '../services/claim-filing.service'
import { toClaimsActor } from './claims-actor'

/** Radicación de cuentas médicas ante pagadores. */
@ApiTags('Claims Audit')
@ApiBearerAuth('JWT-auth')
@Controller('claims-audit/filings')
export class ClaimFilingController {
  constructor(private readonly filingService: ClaimFilingService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Crear radicación (cuenta de cobro) con facturas emitidas de un pagador' })
  @ApiBody({ type: CreateClaimFilingRequestDto })
  @ApiStandardResponse(ClaimFilingResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateClaimFilingRequestDto): Promise<ClaimFilingResponseDto> {
    return this.filingService.create(dto, toClaimsActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Listar radicaciones (paginado)' })
  @ApiStandardResponse(ClaimFilingPageResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: ClaimFilingQueryRequestDto): Promise<ClaimFilingPageResponseDto> {
    return this.filingService.list(query, toClaimsActor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Detalle de radicación con sus facturas' })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ClaimFilingResponseDto> {
    return this.filingService.findById(id, toClaimsActor(ctx))
  }

  @Post(':id/invoices')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Agregar facturas a una radicación preparada' })
  @ApiBody({ type: AddFilingInvoicesRequestDto })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async addInvoices(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddFilingInvoicesRequestDto
  ): Promise<ClaimFilingResponseDto> {
    return this.filingService.addInvoices(id, dto, toClaimsActor(ctx))
  }

  @Delete(':id/invoices/:invoiceId')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Retirar una factura de una radicación preparada' })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async removeInvoice(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string
  ): Promise<ClaimFilingResponseDto> {
    return this.filingService.removeInvoice(id, invoiceId, toClaimsActor(ctx))
  }

  @Post(':id/precheck')
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Lista de verificación previa a radicar (hallazgos)' })
  @ApiStandardResponse(PrecheckResponseDto, 200)
  @ApiStandardError()
  async precheck(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PrecheckResponseDto> {
    return this.filingService.precheck(id, toClaimsActor(ctx))
  }

  @Post(':id/file')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Radicar ante el pagador (preparada → radicada)' })
  @ApiBody({ type: FileClaimFilingRequestDto })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async file(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FileClaimFilingRequestDto
  ): Promise<ClaimFilingResponseDto> {
    return this.filingService.file(id, dto, toClaimsActor(ctx))
  }

  @Post(':id/start-audit')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Marcar en auditoría por el pagador (radicada → en_auditoria)' })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async startAudit(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ClaimFilingResponseDto> {
    return this.filingService.startAudit(id, toClaimsActor(ctx))
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Aprobar sin glosas (→ aprobada)' })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async approve(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ClaimFilingResponseDto> {
    return this.filingService.approve(id, toClaimsActor(ctx))
  }

  @Post(':id/return')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Registrar devolución del pagador (→ devuelta, libera facturas)' })
  @ApiBody({ type: ReturnClaimFilingRequestDto })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async returnFiling(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnClaimFilingRequestDto
  ): Promise<ClaimFilingResponseDto> {
    return this.filingService.returnFiling(id, dto, toClaimsActor(ctx))
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('claims:write')
  @ApiOperation({ summary: 'Cerrar radicación (todas sus glosas cerradas)' })
  @ApiStandardResponse(ClaimFilingResponseDto, 200)
  @ApiStandardError()
  async close(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<ClaimFilingResponseDto> {
    return this.filingService.close(id, toClaimsActor(ctx))
  }
}
