import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  CreateLabAnalyteRequestDto,
  CreateLabTestRequestDto,
  LabCatalogQueryRequestDto,
  UpdateLabAnalyteRequestDto,
  UpdateLabTestRequestDto,
  UpdateLabTestStatusRequestDto
} from '../dto/request/lab-catalog-request.dto'
import { LabTestResponseDto } from '../dto/response/lab-response.dto'
import { LabCatalogService } from '../services/lab-catalog.service'
import { toLabActor } from '../services/lab-context.util'

/** Catálogo de exámenes de laboratorio. */
@ApiTags('Laboratory')
@ApiBearerAuth('JWT-auth')
@Controller('lab/catalog')
export class LabCatalogController {
  constructor(private readonly catalogService: LabCatalogService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Crear examen con analitos y rangos de referencia' })
  @ApiBody({ type: CreateLabTestRequestDto })
  @ApiStandardResponse(LabTestResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateLabTestRequestDto): Promise<LabTestResponseDto> {
    return this.catalogService.create(dto, toLabActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Listar catálogo de exámenes' })
  @ApiStandardResponse(LabTestResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: LabCatalogQueryRequestDto): Promise<LabTestResponseDto[]> {
    return this.catalogService.list(query, toLabActor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Detalle de examen' })
  @ApiStandardResponse(LabTestResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<LabTestResponseDto> {
    return this.catalogService.findById(id, toLabActor(ctx))
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Actualizar examen' })
  @ApiBody({ type: UpdateLabTestRequestDto })
  @ApiStandardResponse(LabTestResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLabTestRequestDto
  ): Promise<LabTestResponseDto> {
    return this.catalogService.update(id, dto, toLabActor(ctx))
  }

  @Patch(':id/status')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Activar o inactivar examen' })
  @ApiBody({ type: UpdateLabTestStatusRequestDto })
  @ApiStandardResponse(LabTestResponseDto, 200)
  @ApiStandardError()
  async setStatus(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLabTestStatusRequestDto
  ): Promise<LabTestResponseDto> {
    return this.catalogService.setStatus(id, dto.isActive, toLabActor(ctx))
  }

  @Post(':id/analytes')
  @HttpCode(201)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Agregar analito con rangos al examen' })
  @ApiBody({ type: CreateLabAnalyteRequestDto })
  @ApiStandardResponse(LabTestResponseDto, 201)
  @ApiStandardError()
  async addAnalyte(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateLabAnalyteRequestDto
  ): Promise<LabTestResponseDto> {
    return this.catalogService.addAnalyte(id, dto, toLabActor(ctx))
  }

  @Patch(':id/analytes/:analyteId')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Actualizar analito (ranges reemplaza todos los rangos)' })
  @ApiBody({ type: UpdateLabAnalyteRequestDto })
  @ApiStandardResponse(LabTestResponseDto, 200)
  @ApiStandardError()
  async updateAnalyte(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('analyteId', ParseUUIDPipe) analyteId: string,
    @Body() dto: UpdateLabAnalyteRequestDto
  ): Promise<LabTestResponseDto> {
    return this.catalogService.updateAnalyte(id, analyteId, dto, toLabActor(ctx))
  }
}
